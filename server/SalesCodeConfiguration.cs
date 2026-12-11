using System.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.Data.SqlClient;

internal static class SalesCodeConfiguration
{
    public static void Map(WebApplication app, string connectionString)
    {
        var routes = app.MapGroup("/api/reports/sales-tracking/groups")
            .RequireAuthorization(new AuthorizeAttribute { Roles = "Admin" });

        routes.MapGet("", async () =>
        {
            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync();
            await using var command = new SqlCommand("""
                select g.Id, coalesce(u.UserName,g.Name), g.SellerUserId,
                       convert(bit,case when upper(trim(g.Name)) in ('OFICINA','RETAIL','AUTOSERVICIOS') then 1 else 0 end)
                from SalesTrackingGroups g left join Users u on u.Id=g.SellerUserId
                where g.Active=1
                union all
                select -u.Id,u.UserName,u.Id,convert(bit,0)
                from Users u where u.Role='Seller' and u.Active=1
                and not exists(select 1 from SalesTrackingGroups g where g.SellerUserId=u.Id and g.Active=1)
                order by 2;
                with historical as (
                    select SellerCode,max(nullif(trim(SellerDescription),'')) Description
                    from HistoricalSalesLines where nullif(trim(SellerCode),'') is not null group by SellerCode
                )
                select coalesce(s.Code,h.SellerCode),coalesce(nullif(trim(s.Name),''),h.Description,''),g.Id
                from Sellers s full join historical h on h.SellerCode=s.Code
                left join SalesTrackingGroupCodes gc on gc.SellerCode=coalesce(s.Code,h.SellerCode)
                left join SalesTrackingGroups g on g.Id=gc.GroupId and g.Active=1
                where s.Active=1 or h.SellerCode is not null or g.Id is not null
                order by 1;
                """, connection);
            await using var reader = await command.ExecuteReaderAsync();
            var groups = new List<object>();
            while (await reader.ReadAsync())
            {
                var name = reader.GetString(1);
                groups.Add(new { id = reader.GetInt32(0), name = name.Equals("AUTOSERVICIOS", StringComparison.OrdinalIgnoreCase) ? "RETAIL" : name, channel = reader.GetBoolean(3) });
            }
            await reader.NextResultAsync();
            var codes = new List<object>();
            while (await reader.ReadAsync())
                codes.Add(new { code = reader.GetString(0), description = reader.GetString(1), groupId = reader.IsDBNull(2) ? (int?)null : reader.GetInt32(2) });
            return Results.Ok(new { groups, codes });
        });

        routes.MapPut("", async (List<CodeChange> changes, HttpContext context) =>
        {
            if (changes.Count is < 1 or > 5000 || changes.Any(x => string.IsNullOrWhiteSpace(x.Code) || x.Code.Length > 30 || x.GroupId == int.MinValue)
                || changes.Select(x => x.Code.Trim()).Distinct(StringComparer.OrdinalIgnoreCase).Count() != changes.Count)
                return Results.BadRequest(new { message = "Revisa los códigos seleccionados." });
            var actor = int.Parse(context.User.FindFirst("uid")!.Value);
            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync();
            await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(IsolationLevel.Serializable);
            try
            {
                foreach (var change in changes.OrderBy(x => x.Code, StringComparer.OrdinalIgnoreCase))
                {
                    await using var command = new SqlCommand("""
                        declare @actual int, @target int=@destination;
                        select @actual=g.Id from SalesTrackingGroupCodes gc with(updlock,holdlock)
                        join SalesTrackingGroups g on g.Id=gc.GroupId and g.Active=1 where gc.SellerCode=@code;
                        if isnull(@actual,0)<>isnull(@previous,0) throw 51201,'Association changed',1;

                        if @target<0
                        begin
                            declare @user int=-@target;
                            set @target=null;
                            select @target=Id from SalesTrackingGroups where SellerUserId=@user;
                            if not exists(select 1 from Users where Id=@user and Active=1 and Role='Seller')
                                throw 51202,'Invalid destination',1;
                            if @target is null
                            begin
                                insert SalesTrackingGroups(Name,GroupType,SellerUserId)
                                select concat('USER:',Id),'Seller',Id from Users where Id=@user;
                                set @target=scope_identity();
                            end
                            else update SalesTrackingGroups set Active=1 where Id=@target;
                        end;
                        if @target is not null and not exists(select 1 from SalesTrackingGroups where Id=@target and Active=1)
                            throw 51202,'Invalid destination',1;
                        if isnull(@actual,0)=isnull(@target,0) return;
                        if @target is not null and not exists(select 1 from Sellers where Code=@code)
                        begin
                            insert Sellers(Code,Name,Active)
                            select top(1) SellerCode,left(coalesce(nullif(trim(SellerDescription),''),SellerCode),180),0
                            from HistoricalSalesLines where SellerCode=@code order by SaleAtLocal desc,SourceDataset,SourceRow;
                            if @@rowcount=0 throw 51202,'Invalid code',1;
                        end;
                        update SalesTrackingGroupCodes
                        set GroupId=@target,IsExplicit=1,UpdatedByUserId=@actor,UpdatedAt=sysutcdatetime() where SellerCode=@code;
                        if @@rowcount=0 and @target is not null
                            insert SalesTrackingGroupCodes(GroupId,SellerCode,UpdatedByUserId,IsExplicit) values(@target,@code,@actor,1);
                        insert dbo.CommercialAssociationAudit(AssociationType,SubjectKey,PreviousValue,NewValue,ActorUserId)
                        values('TrackingCode',@code,convert(varchar(30),@actual),convert(varchar(30),@target),@actor);
                        """, connection, transaction);
                    command.Parameters.Add("@code", SqlDbType.VarChar, 30).Value = change.Code.Trim();
                    command.Parameters.Add("@previous", SqlDbType.Int).Value = (object?)change.PreviousGroupId ?? DBNull.Value;
                    command.Parameters.Add("@destination", SqlDbType.Int).Value = (object?)change.GroupId ?? DBNull.Value;
                    command.Parameters.Add("@actor", SqlDbType.Int).Value = actor;
                    await command.ExecuteNonQueryAsync();
                }
                await transaction.CommitAsync();
                return Results.Ok(new { saved = true });
            }
            catch (SqlException ex) when (ex.Number is 51201 or 1205 or 2601 or 2627)
            {
                return Results.Conflict(new { message = "La configuración cambió mientras editabas. Abre nuevamente el gestor para recargar las asociaciones." });
            }
            catch (SqlException ex) when (ex.Number == 51202)
            {
                return Results.BadRequest(new { message = "El código o el destino seleccionado ya no está disponible." });
            }
        });
    }

    public record CodeChange(string Code, int? PreviousGroupId, int? GroupId);
}
