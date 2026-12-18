using System.Data;
using System.Diagnostics;
using System.Text.Json;
using ExcelDataReader;
using Microsoft.Data.SqlClient;

public static class CommercialPortfolioEndpoints
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    public static void MapCommercialPortfolio(this WebApplication app, string connectionString)
    {
        CommercialSalesDocuments.Map(app, connectionString);
        var group=app.MapGroup("/api/commercial-portfolio").RequireAuthorization();
        group.AddEndpointFilter(async (context,next)=>
        {
            try { return await next(context); }
            catch(SqlException error) when(error.Number==1205 && HttpMethods.IsPost(context.HttpContext.Request.Method))
            {
                return Results.Conflict(new{message="Otra operación está actualizando la cartera. Vuelve a revisar el impacto antes de confirmar."});
            }
        });
        group.AddEndpointFilter(async (context,next)=>
        {
            var h=context.HttpContext;
            if(h.User.IsInRole("Admin"))return await next(context);
            var action=h.Request.Path.Value?["/api/commercial-portfolio".Length..]??"";
            if(action=="/access")return await next(context);
            var rights=await Permissions(connectionString,h);
            var allowed=action switch
            {
                "/clients" => rights.Contains("Read"),
                "/template" or "/read-distribution" => rights.IsSupersetOf(["Read","Import"]),
                "/preview" => rights.IsSupersetOf(["Read","Transfer"]),
                "/operations" when HttpMethods.IsPost(h.Request.Method) => rights.IsSupersetOf(["Read","Transfer","Confirm"]),
                _ when action.EndsWith("/reverse",StringComparison.Ordinal) => rights.IsSupersetOf(["Read","Reverse","Confirm"]),
                _ when action.StartsWith("/operations",StringComparison.Ordinal) => rights.Contains("Read"),
                _ => false
            };
            return allowed?await next(context):Results.Forbid();
        });
        group.MapGet("/access",async (HttpContext h)=>
        {
            var rights=await Permissions(connectionString,h);
            return Results.Ok(new{read=rights.Contains("Read"),transfer=rights.Contains("Transfer"),
                import=rights.Contains("Import"),confirm=rights.Contains("Confirm"),reverse=rights.Contains("Reverse")});
        });
        group.MapGet("/access/{userId:int}",async(int userId,HttpContext h)=>
        {
            if(!h.User.IsInRole("Admin"))return Results.Forbid();
            await using var c=await Open(connectionString);
            using var q=new SqlCommand("select Permission from CommercialPortfolioPermissions where UserId=@id order by Permission",c);
            q.Parameters.AddWithValue("@id",userId);
            using var r=await q.ExecuteReaderAsync();var values=new List<string>();
            while(await r.ReadAsync())values.Add(r.GetString(0));
            return Results.Ok(values);
        });
        group.MapPut("/access/{userId:int}",async(int userId,List<string> permissions,HttpContext h)=>
        {
            if(!h.User.IsInRole("Admin"))return Results.Forbid();
            if(permissions.Any(item=>!AccessRights.Contains(item)))return Results.BadRequest(new{message="Permiso de cartera inválido."});
            await using var c=await Open(connectionString);
            await using var tx=(SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable);
            using var q=new SqlCommand("""
                delete from CommercialPortfolioPermissions where UserId=@id;
                insert CommercialPortfolioPermissions(UserId,Permission)
                select distinct @id,value from openjson(@permissions)
                """,c,tx);
            q.Parameters.AddWithValue("@id",userId);q.Parameters.AddWithValue("@permissions",JsonSerializer.Serialize(permissions));
            await q.ExecuteNonQueryAsync();await tx.CommitAsync();return Results.Ok(new{saved=true});
        });
        group.MapGet("/template",async(DateOnly? effectiveDate)=>
        {
            var day=effectiveDate??Today();
            await using var c=await Open(connectionString);
            using var cmd=new SqlCommand("""
                select p.ClientCode,c.Ruc,p.ClientName,coalesce(u.UserName,'') from dbo.fn_CommercialPortfolio(@date) p
                join Clients c on c.Id=p.ClientId left join Users u on u.Id=p.SellerUserId order by p.ClientCode
                """,c);
            cmd.Parameters.AddWithValue("@date",day.ToDateTime(TimeOnly.MinValue));
            using var r=await cmd.ExecuteReaderAsync();
            var rows=new List<string[]>();
            while(await r.ReadAsync())rows.Add([r.GetString(0),r.GetString(1),r.GetString(2),r.GetString(3),"",day.ToString("yyyy-MM-dd")]);
            return Results.File(CommercialHistoricalImports.Template(["CODIGO_CLIENTE","RUC","RAZON_SOCIAL","VENDEDOR_ACTUAL","NUEVO_VENDEDOR","FECHA_VIGENCIA"],rows),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","plantilla-distribucion-clientes.xlsx");
        });
        group.MapGet("/rules",async (int? page) =>
        {
            await using var c=await Open(connectionString);
            using var cmd=new SqlCommand("""
                select r.Id,r.SourceCategory,r.SellerCode,r.TargetCategory,r.Reason,u.UserName,r.RecordedAt
                from dbo.CommercialClassificationRules r join dbo.Users u on u.Id=r.ActorUserId
                order by r.Id desc offset @skip rows fetch next 50 rows only
                """,c);
            cmd.Parameters.AddWithValue("@skip",(Math.Clamp(page??1,1,100000)-1)*50);
            using var reader=await cmd.ExecuteReaderAsync();var rows=new List<object>();
            while(await reader.ReadAsync())rows.Add(new{id=reader.GetInt32(0),source=reader.GetString(1),sellerCode=reader.GetString(2),target=reader.IsDBNull(3)?null:reader.GetString(3),reason=reader.GetString(4),actor=reader.GetString(5),recordedAt=reader.GetDateTime(6)});
            return Results.Ok(rows);
        });
        group.MapPost("/rules",async (CommercialRule rule,HttpContext h) =>
        {
            var category=(rule.Source??"").Trim().ToUpperInvariant();var code=(rule.SellerCode??"").Trim().ToUpperInvariant();
            var reason=(rule.Reason??"").Trim();
            if(category.Length is <1 or >100 || code.Length>30 || reason.Length is <5 or >500 ||
                rule.Target is not (null or "LICORES" or "ALIMENTOS" or "LIMPIEZA" or "OFICINA" or "OTROS"))
                return Results.BadRequest(new{message="Revisa la categoría de origen, el destino y el motivo."});
            await using var c=await Open(connectionString);
            using var cmd=new SqlCommand("""
                if @code<>'' and not exists(select 1 from dbo.Sellers where Code=@code) begin select 0;return;end;
                insert dbo.CommercialClassificationRules(SourceCategory,SellerCode,TargetCategory,Reason,ActorUserId)
                   values(@category,@code,@target,@reason,@actor);
                select convert(int,scope_identity());
                """,c);
            cmd.Parameters.AddWithValue("@category",category);cmd.Parameters.AddWithValue("@code",code);
            cmd.Parameters.AddWithValue("@target",(object?)rule.Target??DBNull.Value);cmd.Parameters.AddWithValue("@reason",reason);cmd.Parameters.AddWithValue("@actor",Actor(h));
            var id=(int)(await cmd.ExecuteScalarAsync())!;
            return id==0?Results.BadRequest(new{message="El código comercial no existe."}):Results.Ok(new{id});
        });
        app.MapGet("/api/reports/commercial-movements",async (DateOnly from,DateOnly to,DateOnly? portfolioDate,bool? original,string? column,string? search,int? page,bool? export,bool? includeAlimentos,bool? includeLimpieza,string? category,string? origin,int? layoutVersion,HttpContext h) =>
        {
            if(from.Year<1900 || to.Year>2200 || to<from || to.DayNumber-from.DayNumber>366)
                return Results.BadRequest(new {message="Selecciona un periodo de hasta un año."});
            var all=h.User.IsInRole("Admin") || h.User.IsInRole("Approver") && h.User.FindFirst("approval_area")?.Value is "Commercial" or "Alfredo";
            var own=$"USER:{Actor(h)}";
            if(string.Equals(column,"UNCLASSIFIED",StringComparison.OrdinalIgnoreCase)&&!h.User.IsInRole("Admin"))return Results.Forbid();
            if(!all && !h.User.IsInRole("Seller"))return Results.Forbid();
            if(!all && column is not null && column!=own)return Results.Forbid();
            await using var c=await Open(connectionString);
            var layout=await CommercialTrackingLayout.Read(c,version:layoutVersion);
            if(layout.Version<0)return Results.NotFound(new{message="La versión del seguimiento no existe."});
            var source=$"""
                from dbo.fn_CommercialMovements(@from,@until,@portfolio,@original) m
                {CommercialTrackingLayout.MovementProjection}
                where (@column='' or display.ColumnKey=@column)
                  and (@food=1 or display.ColumnKey<>'BRAND:ALIMENTOS') and (@cleaning=1 or display.ColumnKey<>'BRAND:LIMPIEZA')
                  and (@category=''
                    or (@category in ('RETAIL','AUTOSERVICIOS') and display.ColumnKey='BRAND:AUTOSERVICIOS')
                    or (@category not in ('RETAIL','AUTOSERVICIOS') and Category=@category))
                  and (@origin='' or (@origin='orders' and SourceDataset='PEDIDOS') or (@origin='historic' and SourceDataset<>'PEDIDOS'))
                  and (@search='' or charindex(@search,ClientCode)>0 or charindex(@search,ClientName)>0
                    or charindex(@search,InvoiceNumber)>0 or charindex(@search,ProductCode)>0
                    or charindex(@search,ProductDescription)>0 or charindex(@search,Category)>0
                    or charindex(@search,OriginalSellerCode)>0 or charindex(@search,OriginalSellerName)>0)
                """;
            using var cmd=new SqlCommand($"""
                set nocount on;
                select m.SourceDataset,m.SourceRow,m.SaleAtLocal,m.InvoiceNumber,m.ClientCode,m.ClientName,m.ProductCode,
                       m.ProductDescription,m.Category,m.OriginalSellerCode,m.OriginalSellerName,m.OriginalUserId,m.PortfolioUserId,
                       m.Amount,display.ColumnKey,m.ColumnKey BaseColumnKey into #filtered {source};
                select count_big(*),coalesce(sum(Amount),0) from #filtered;
                select SourceDataset,SourceRow,SaleAtLocal,InvoiceNumber,ClientCode,ClientName,ProductCode,ProductDescription,
                    Category,OriginalSellerCode,OriginalSellerName,OriginalUserId,PortfolioUserId,ColumnKey,Amount,
                    (select UserName from dbo.Users where
                       case when BaseColumnKey like 'USER:%' then BaseColumnKey else ColumnKey end=concat('USER:',Id)) AssignedSeller,
                    case when ColumnKey='UNCLASSIFIED' then N'Línea sin clasificación'
                         when ColumnKey='UNASSIGNED' then N'Código sin asociación inequívoca'
                         when ColumnKey='BRAND:OTROS' and BaseColumnKey like 'USER:%' then N'Agrupación de vendedores'
                         when ColumnKey like 'BRAND:%' then N'Clasificación comercial'
                         when PortfolioUserId is not null and (OriginalUserId is null or OriginalUserId<>PortfolioUserId) then N'Redistribución de cartera'
                         when PortfolioUserId is not null then N'Conservado en la cartera'
                         when @original=1 then N'Vendedor original'
                         else N'Cartera sin cambio aplicable' end AttributionReason
                from #filtered
                order by SaleAtLocal desc,SourceDataset,SourceRow offset @skip rows fetch next @take rows only
                """,c);
            cmd.Parameters.AddWithValue("@from",from.ToDateTime(TimeOnly.MinValue));
            cmd.Parameters.AddWithValue("@until",to.AddDays(1).ToDateTime(TimeOnly.MinValue));
            cmd.Parameters.AddWithValue("@portfolio",(portfolioDate??Today()).ToDateTime(TimeOnly.MinValue));
            cmd.Parameters.AddWithValue("@original",original??false);
            cmd.Parameters.AddWithValue("@column",all?column??"":own);
            var query=(search??"").Trim();
            cmd.Parameters.AddWithValue("@search",query[..Math.Min(query.Length,150)]);
            cmd.Parameters.AddWithValue("@skip",export==true?0:(Math.Clamp(page??1,1,100000)-1)*100);
            cmd.Parameters.AddWithValue("@take",export==true?50000:100);
            cmd.Parameters.AddWithValue("@food",includeAlimentos??true);
            cmd.Parameters.AddWithValue("@cleaning",includeLimpieza??true);
            var categoryFilter=(category??"").Trim();
            cmd.Parameters.AddWithValue("@category",categoryFilter[..Math.Min(categoryFilter.Length,100)]);
            cmd.Parameters.AddWithValue("@origin",origin is "orders" or "historic"?origin:"");
            CommercialTrackingLayout.Bind(cmd,layout,all?0:Actor(h));
            using var r=await cmd.ExecuteReaderAsync(h.RequestAborted);
            await r.ReadAsync(h.RequestAborted);
            var count=r.GetInt64(0);
            var amount=r.GetDecimal(1);
            if(export==true && count>50000)
                return Results.BadRequest(new{message="Reduce el periodo o aplica filtros para exportar hasta 50 000 movimientos."});
            await r.NextResultAsync();
            var rows=new List<object>();
            string? Str(int i)=>r.IsDBNull(i)?null:r.GetString(i);
            if(export==true)
            {
                var excel=new List<string[]>();
                while(await r.ReadAsync())excel.Add([
                    Str(0)??"", Convert.ToString(r.GetValue(1),System.Globalization.CultureInfo.InvariantCulture)??"",
                    r.GetDateTime(2).ToString("yyyy-MM-dd"),Str(3)??"",Str(4)??"",Str(5)??"",Str(6)??"",Str(7)??"",
                    Str(8)??"",Str(9)??"",Str(10)??"",Str(15)??Str(13)??"",Str(16)??"",r.GetDecimal(14).ToString("0.00",System.Globalization.CultureInfo.InvariantCulture)
                ]);
                var headings=new[]{"Origen","Fila","Fecha","Documento","Código cliente","Cliente","Código producto","Producto","Línea","Código original","Vendedor original","Clasificación","Motivo","VN"};
                return Results.File(CommercialHistoricalImports.Template(headings,excel,numericLast:true),
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",$"ventas-{from:yyyy-MM-dd}-{to:yyyy-MM-dd}.xlsx");
            }
            while(await r.ReadAsync(h.RequestAborted))rows.Add(new{dataset=Str(0),row=Convert.ToInt64(r.GetValue(1)),date=r.GetDateTime(2),document=Str(3),clientCode=Str(4),client=Str(5),productCode=Str(6),product=Str(7),category=Str(8),originalCode=Str(9),originalSeller=Str(10),originalUserId=NullableInt(r,11),portfolioUserId=NullableInt(r,12),column=Str(13),amount=r.GetDecimal(14),assignedSeller=Str(15),reason=Str(16)});
            return Results.Ok(new { rows,amount,count });
        }).RequireAuthorization();
        group.MapGet("/clients", async (DateOnly? date, string? search, int? seller, bool? unassigned, int? page, DateOnly? from, DateOnly? to, bool? sellerSales, HttpContext h) =>
        {
            var timer=Stopwatch.StartNew();
            var asOf=date??Today();
            var last=to??Today();
            var first=from??new DateOnly(last.Year,last.Month,1);
            if(first>last||first.Year<2000||last.Year>2100)return Results.BadRequest(new{message="Revisa el periodo de ventas."});
            await using var c=await Open(connectionString);
            var connection=timer.Elapsed;
            using var cmd=new SqlCommand("""
                select p.ClientId,p.ClientCode,p.ClientName,c.Ruc,p.SellerUserId,u.UserName,u.Active,
                    convert(bit,case when p.AssignmentOperationId is null then 0 else 1 end) HasExplicitAssignment
                into #portfolio from dbo.fn_CommercialPortfolio(@date) p
                join dbo.Clients c on c.Id=p.ClientId left join dbo.Users u on u.Id=p.SellerUserId;
                select ClientId,ClientCode,ClientName,Ruc,SellerUserId,UserName,Active,HasExplicitAssignment into #filtered
                from #portfolio
                where (@search='' or charindex(@search,ClientCode collate Latin1_General_100_CI_AI)>0
                    or charindex(@search,ClientName collate Latin1_General_100_CI_AI)>0
                    or charindex(@search,Ruc)>0 or charindex(@search,UserName collate Latin1_General_100_CI_AI)>0)
                    and (@seller is null or SellerUserId=@seller)
                    and (@unassigned=0 or SellerUserId is null or Active=0);
                select count(*) from #filtered;
                select * into #page from #filtered order by ClientCode,ClientId offset @skip rows fetch next 50 rows only;
                select h.PortfolioClientId ClientId,sum(h.Amount) Amount into #sales
                from dbo.fn_CommercialHistorical(@first,@until,@date,0,N'[]') h
                where @sellerSales=1 and h.Category='LICORES' and (h.ColumnKey like 'USER:%' or h.ColumnKey in('UNASSIGNED','BRAND:OTROS'))
                group by h.PortfolioClientId;
                select p.ClientId,sum(h.AmountPEN) NetAmount into #pageSales
                from dbo.vw_CommercialEffectiveHistorical h
                left join dbo.CommercialHistoricalOrigin origin on origin.SourceDataset=h.SourceDataset and origin.SourceRow=h.SourceRow
                left join dbo.Clients matched on origin.ClientId is null and matched.Code=h.ClientCode
                join #page p on p.ClientId=coalesce(origin.ClientId,matched.Id)
                where h.SaleAtLocal>=@first and h.SaleAtLocal<@until group by p.ClientId;
                select p.*,coalesce(s.Amount,0),coalesce(n.NetAmount,0) from #page p
                left join #sales s on s.ClientId=p.ClientId left join #pageSales n on n.ClientId=p.ClientId
                order by p.ClientCode,p.ClientId;
                select u.Id,u.UserName,u.Active,count(p.ClientId),coalesce(sum(s.Amount),0)
                from dbo.Users u left join #portfolio p on p.SellerUserId=u.Id left join #sales s on s.ClientId=p.ClientId
                where u.Role='Seller' group by u.Id,u.UserName,u.Active order by u.Active desc,u.UserName;
                select count(*),count(case when SellerUserId is null or Active=0 then 1 end),
                    (select count(distinct d.ClientId) from CommercialPortfolioChanges d
                     join CommercialPortfolioOperations o on o.Id=d.OperationId
                     where o.EffectiveDate between dateadd(day,-29,@date) and @date),
                    (select count(*) from CommercialPortfolioOperations o
                     where o.EffectiveDate between dateadd(day,-29,@date) and @date)
                from #portfolio;
                """,c);
            cmd.Parameters.AddWithValue("@date",asOf.ToDateTime(TimeOnly.MinValue));
            cmd.Parameters.AddWithValue("@first",first.ToDateTime(TimeOnly.MinValue));cmd.Parameters.AddWithValue("@until",last.AddDays(1).ToDateTime(TimeOnly.MinValue));
            var term=(search??"").Trim();
            cmd.Parameters.AddWithValue("@search",term[..Math.Min(term.Length,150)]);
            cmd.Parameters.AddWithValue("@seller",(object?)seller??DBNull.Value);
            cmd.Parameters.AddWithValue("@unassigned",unassigned??false);
            cmd.Parameters.Add("@sellerSales",SqlDbType.Bit).Value=sellerSales??true;
            cmd.Parameters.AddWithValue("@skip",(Math.Clamp(page??1,1,100000)-1)*50);
            using var r=await cmd.ExecuteReaderAsync(h.RequestAborted);
            await r.ReadAsync();var total=r.GetInt32(0);
            await r.NextResultAsync();
            var clients=new List<object>();var sellers=new List<object>();
            while(await r.ReadAsync())clients.Add(new{id=r.GetInt32(0),code=r.GetString(1),name=r.GetString(2),ruc=r.GetString(3),
                sellerUserId=NullableInt(r,4),seller=r.IsDBNull(5)?null:r.GetString(5),sellerActive=!r.IsDBNull(6)&&r.GetBoolean(6),
                hasExplicitAssignment=r.GetBoolean(7),historical=r.GetDecimal(8),netSales=r.GetDecimal(9)});
            await r.NextResultAsync();
            while(await r.ReadAsync())sellers.Add(new{id=r.GetInt32(0),name=r.GetString(1),active=r.GetBoolean(2),clients=r.GetInt32(3),historical=r.GetDecimal(4)});
            await r.NextResultAsync();await r.ReadAsync();
            return Measured(h,timer,connection,new{clients,sellers,total,summary=new{clients=r.GetInt32(0),unassigned=r.GetInt32(1),recent=r.GetInt32(2),transfers=r.GetInt32(3)}});
        });

        group.MapGet("/operations", async (int? page,bool? scheduled) =>
        {
            await using var c = await Open(connectionString);
            using var cmd = new SqlCommand("""
                with operations as (
                    select o.* from dbo.CommercialPortfolioOperations o
                    where @scheduled is null or @scheduled=case when o.EffectiveDate>@today then 1 else 0 end
                    order by o.Id desc offset @skip rows fetch next 50 rows only
                )
                select o.Id,o.EffectiveDate,o.RecordedAt,o.Reason,u.UserName,o.ReversesId,items.Clients,
                    origins.Names,targets.Names
                from operations o join dbo.Users u on u.Id=o.ActorUserId
                cross apply (select count(*) Clients from dbo.CommercialPortfolioChanges where OperationId=o.Id) items
                outer apply (select string_agg(convert(nvarchar(max),x.Name),N', ') Names from (
                    select distinct coalesce(old.UserName,N'Sin asignar') Name from dbo.CommercialPortfolioChanges d
                    left join dbo.Users old on old.Id=d.PreviousUserId where d.OperationId=o.Id) x) origins
                outer apply (select string_agg(convert(nvarchar(max),x.Name),N', ') Names from (
                    select distinct coalesce(next.UserName,N'Sin asignar') Name from dbo.CommercialPortfolioChanges d
                    left join dbo.Users next on next.Id=d.SellerUserId where d.OperationId=o.Id) x) targets
                order by o.Id desc
                """, c);
            cmd.Parameters.AddWithValue("@skip", (Math.Clamp(page ?? 1, 1, 100000) - 1) * 50);
            cmd.Parameters.Add("@scheduled",SqlDbType.Bit).Value=(object?)scheduled??DBNull.Value;
            cmd.Parameters.Add("@today",SqlDbType.Date).Value=Today().ToDateTime(TimeOnly.MinValue);
            using var r = await cmd.ExecuteReaderAsync();
            var rows = new List<object>();
            while(await r.ReadAsync()) rows.Add(new {id=r.GetInt64(0), effectiveDate=r.GetDateTime(1).ToString("yyyy-MM-dd"), recordedAt=r.GetDateTime(2), reason=r.GetString(3), actor=r.GetString(4), reversesId=r.IsDBNull(5)?(long?)null:r.GetInt64(5), clients=r.GetInt32(6), origin=r.IsDBNull(7)?"—":r.GetString(7), destination=r.IsDBNull(8)?"—":r.GetString(8), status=r.GetDateTime(1).Date>Today().ToDateTime(TimeOnly.MinValue)?"Programada":"Aplicada"});
            return Results.Ok(rows);
        });

        group.MapGet("/operations/{id:long}", async (long id) =>
        {
            await using var c = await Open(connectionString);
            using var cmd = new SqlCommand("""
                select c.Code,c.Name,old.UserName,next.UserName
                from dbo.CommercialPortfolioChanges d join dbo.Clients c on c.Id=d.ClientId
                left join dbo.Users old on old.Id=d.PreviousUserId left join dbo.Users next on next.Id=d.SellerUserId
                where d.OperationId=@id order by c.Code
                """, c);
            cmd.Parameters.AddWithValue("@id",id);
            using var r = await cmd.ExecuteReaderAsync();
            var rows=new List<object>();
            while(await r.ReadAsync()) rows.Add(new {code=r.GetString(0),name=r.GetString(1),previous=r.IsDBNull(2)?null:r.GetString(2),next=r.IsDBNull(3)?null:r.GetString(3)});
            return Results.Ok(rows);
        });

        group.MapPost("/preview", async (PortfolioRequest x,HttpContext h) => await Change(connectionString,x,Actor(h),true,null,h));
        group.MapPost("/read-distribution",async (IFormFile file,DateOnly effectiveDate) =>
        {
            if(file.Length is <=0 or > 5_000_000 || Path.GetExtension(file.FileName).ToLowerInvariant() is not (".xls" or ".xlsx"))
                return Results.BadRequest(new{message="Selecciona un archivo Excel de hasta 5 MB."});
            var proposed=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
            var sourceRows=new Dictionary<string,int>(StringComparer.OrdinalIgnoreCase);
            try
            {
                System.Text.Encoding.RegisterProvider(System.Text.CodePagesEncodingProvider.Instance);
                using var source=file.OpenReadStream();
                using var excel=ExcelReaderFactory.CreateReader(source);
                string Cell(int i)=>i<excel.FieldCount?(Convert.ToString(excel.GetValue(i),System.Globalization.CultureInfo.InvariantCulture)??"").Trim():"";
                if(!excel.Read())return Results.BadRequest(new{message="El archivo está vacío."});
                var headers=Enumerable.Range(0,excel.FieldCount).Select(i=>Cell(i).ToUpperInvariant()).ToList();
                var clientColumn=headers.IndexOf("CODIGO_CLIENTE");var sellerColumn=headers.IndexOf("NUEVO_VENDEDOR");
                if(sellerColumn<0)sellerColumn=headers.IndexOf("CODIGO_VENDEDOR");
                var dateColumn=headers.IndexOf("FECHA_VIGENCIA");var seen=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                if(clientColumn<0 || sellerColumn<0)return Results.BadRequest(new{message="Se requieren CODIGO_CLIENTE y NUEVO_VENDEDOR como texto."});
                while(excel.Read())
                {
                    var client=Cell(clientColumn);var seller=Cell(sellerColumn);
                    if(client.Length==0 && seller.Length==0)continue;
                    if(!seen.Add(client))return Results.BadRequest(new{message=$"Fila {excel.Depth+1}: el cliente {client} está repetido."});
                    if(seller.Length==0)continue;
                    if(dateColumn>=0 && Cell(dateColumn).Length>0 && !MatchesDate(excel.GetValue(dateColumn),effectiveDate))
                        return Results.BadRequest(new{message=$"Fila {excel.Depth+1}: la fecha de vigencia debe coincidir con la fecha de la operación."});
                    if(proposed.Count>=10000 || client.Length is 0 or >30 || seller.Length is 0 or >30 ||
                        excel.GetValue(clientColumn) is not string || excel.GetValue(sellerColumn) is not string ||
                        !proposed.TryAdd(client,seller))
                        return Results.BadRequest(new{message=$"Fila {excel.Depth+1}: código inválido, numérico o repetido. Conserva los ceros iniciales y usa texto."});
                    sourceRows.Add(client,excel.Depth+1);
                }
            }
            catch(Exception e) when(e is not OperationCanceledException)
            {
                return Results.BadRequest(new{message="No se pudo leer el archivo Excel."});
            }
            if(proposed.Count==0)return Results.BadRequest(new{message="El archivo no tiene clientes para asignar."});
            await using var c=await Open(connectionString);
            using var cmd=new SqlCommand("""
                with codes as (
                    select x.SellerCode,min(x.UserId) UserId
                    from UserSellerCodes x join Users u on u.Id=x.UserId and u.Active=1 and u.Role='Seller'
                    group by x.SellerCode having count(distinct x.UserId)=1
                )
                select v.[key],v.value,p.ClientId,p.SellerUserId,coalesce(direct.Id,c.UserId),p.ClientName,
                    convert(bit,case when p.AssignmentOperationId is null then 0 else 1 end)
                from openjson(@rows) v left join dbo.fn_CommercialPortfolio(@effective) p on p.ClientCode=v.[key] collate database_default
                left join codes c on c.SellerCode=v.value
                left join Users direct on direct.UserName=v.value and direct.Role='Seller' and direct.Active=1
                """,c);
            cmd.Parameters.AddWithValue("@rows",JsonSerializer.Serialize(proposed));
            cmd.Parameters.AddWithValue("@effective",effectiveDate.ToDateTime(TimeOnly.MinValue));
            using var r=await cmd.ExecuteReaderAsync();
            var errors=new List<object>();var changes=new List<object>();var unchanged=0;
            while(await r.ReadAsync())
            {
                var client=NullableInt(r,2);var previous=NullableInt(r,3);var next=NullableInt(r,4);
                if(client is null || next is null)
                {
                    var code=r.GetString(0);
                    var row=sourceRows[code];
                    var reason=client is null?"Cliente desconocido":"Código sin un vendedor activo inequívoco";
                    errors.Add(new{row,clientCode=code,sellerCode=r.GetString(1),message=$"Fila {row}: {reason}"});
                }
                else if(previous==next)unchanged++;
                else changes.Add(new{clientId=client,previousUserId=previous,sellerUserId=next,code=r.GetString(0),name=r.GetString(5),previousHasAssignment=r.GetBoolean(6)});
            }
            return Results.Ok(new{changes,errors,unchanged});
        }).DisableAntiforgery();
        group.MapPost("/operations", async (PortfolioRequest x,HttpContext h) => await Change(connectionString,x,Actor(h),false,null,h));
        group.MapPost("/operations/{id:long}/reverse", async (long id,PortfolioReverse x,HttpContext h) =>
        {
            await using var c = await Open(connectionString);
            using var cmd = new SqlCommand("select ClientId,PreviousUserId,SellerUserId,PreviousHasAssignment,HasAssignment from dbo.CommercialPortfolioChanges where OperationId=@id",c);
            cmd.Parameters.AddWithValue("@id",id);
            using var r=await cmd.ExecuteReaderAsync();
            var changes=new List<PortfolioMove>();
            while(await r.ReadAsync()) changes.Add(new(r.GetInt32(0),NullableInt(r,1),NullableInt(r,2),r.GetBoolean(3),r.GetBoolean(4)));
            if(changes.Count==0)return Results.NotFound();
            return await Change(connectionString,new(x.EffectiveDate,x.Reason,x.EffectiveDate,changes),Actor(h),false,id,h);
        });
    }

    private static async Task<IResult> Change(string cs,PortfolioRequest x,int actor,bool preview,long? reverses,HttpContext h)
    {
        var timer=Stopwatch.StartNew();
        var first=x.From??new DateOnly(x.Cutoff.Year,x.Cutoff.Month,1);
        if (!preview&&reverses is null&&!x.Confirmed)return Results.BadRequest(new{message="Confirma la redistribución antes de aplicarla."});
        if (first>x.Cutoff||first.Year<2000||x.EffectiveDate.Year < 2000 || x.EffectiveDate.Year > 2100 || x.Cutoff.Year < 2000 || x.Cutoff.Year > 2100 ||
            x.Changes is not { Count: > 0 and <= 10000 } || x.Changes.Select(v=>v.ClientId).Distinct().Count()!=x.Changes.Count ||
            x.Reason?.Trim().Length>500)
            return Results.BadRequest(new { message="Indica un periodo válido y hasta 10 000 clientes únicos." });
        await using var c=await Open(cs);
        var connection=timer.Elapsed;
        await using var tx=(SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable);
        using(var tables=new SqlCommand("""
            create table #moves(ClientId int primary key, SellerUserId int null, PreviousUserId int null,
                HasAssignment bit not null,PreviousHasAssignment bit not null);
            create table #before(SourceDataset varchar(100) not null,SourceRow bigint not null,
                ColumnKey nvarchar(106),Amount decimal(19,4),Category nvarchar(100),
                PortfolioClientId int,PortfolioTransferEligible bit not null);
            create table #after(SourceDataset varchar(100) not null,SourceRow bigint not null,
                ColumnKey nvarchar(106),Amount decimal(19,4));
            """,c,tx))await tables.ExecuteNonQueryAsync();
        using var prepareMoves=Command("""
            insert #moves select ClientId,SellerUserId,PreviousUserId,coalesce(HasAssignment,1),coalesce(PreviousHasAssignment,1)
            from openjson(@changes) with(ClientId int '$.clientId', SellerUserId int '$.sellerUserId', PreviousUserId int '$.previousUserId',
                HasAssignment bit '$.hasAssignment',PreviousHasAssignment bit '$.previousHasAssignment');
            """);
        prepareMoves.Parameters.Add("@changes",SqlDbType.NVarChar,-1).Value=JsonSerializer.Serialize(x.Changes,Json);
        await prepareMoves.ExecuteNonQueryAsync();
        using var check=Command("""
            select count(*) from #moves v
            left join dbo.fn_CommercialPortfolio(@effective) p on p.ClientId=v.ClientId
            left join dbo.Users u on u.Id=v.SellerUserId and u.Active=1 and u.Role='Seller'
            where p.ClientId is null or (v.SellerUserId is not null and u.Id is null)
              or isnull(p.SellerUserId,0)<>isnull(v.PreviousUserId,0)
              or convert(bit,case when p.AssignmentOperationId is null then 0 else 1 end)<>v.PreviousHasAssignment
              or (v.HasAssignment=v.PreviousHasAssignment and isnull(v.SellerUserId,0)=isnull(v.PreviousUserId,0))
              or exists(select 1 from dbo.CommercialPortfolioChanges d
                join dbo.CommercialPortfolioOperations o on o.Id=d.OperationId
                where d.ClientId=v.ClientId and (o.EffectiveDate>@effective or (@reverses is not null and o.Id>@reverses)))
              or (@reverses is not null and not exists(select 1 from dbo.CommercialPortfolioOperations
                where Id=@reverses and EffectiveDate<=@effective))
              or exists(select 1 from dbo.CommercialPortfolioOperations where ReversesId=@reverses)
            """);
        if ((int)(await check.ExecuteScalarAsync())!>0)
            return Results.Conflict(new {message="Hay clientes con asignaciones modificadas, fechas incompatibles, destinos inactivos o cambios sin efecto. Actualiza la cartera."});

        // The preview needs the period baseline for seller balances. Confirmation only needs the affected clients.
        var affectedJoin=preview?"":"join #moves scope on scope.ClientId=h.PortfolioClientId";
        using var captureBefore=Command($"""
            insert #before
            select h.SourceDataset,h.SourceRow,h.ColumnKey,h.Amount,h.Category,h.PortfolioClientId,h.PortfolioTransferEligible
            from dbo.fn_CommercialMovements(@first,dateadd(day,1,@cutoff),@effective,0) h
            {affectedJoin};
            create unique clustered index IX_Before on #before(SourceDataset,SourceRow);
            """);
        captureBefore.Parameters.AddWithValue("@first",first.ToDateTime(TimeOnly.MinValue));
        captureBefore.Parameters.AddWithValue("@cutoff",x.Cutoff.ToDateTime(TimeOnly.MinValue));
        await captureBefore.ExecuteNonQueryAsync();

        // Write inside the serializable transaction before calculating the target state. Preview rolls this back.
        // This makes implicit fallback, explicit assignment and explicit unassignment use the same production functions.
        using var write=Command("""
            insert dbo.CommercialPortfolioOperations(EffectiveDate,Reason,ActorUserId,ReversesId)
                values(@effective,@reason,@actor,@reverses);
            declare @operation bigint=scope_identity();
            insert dbo.CommercialPortfolioChanges(OperationId,ClientId,PreviousUserId,SellerUserId,PreviousHasAssignment,HasAssignment)
                select @operation,ClientId,PreviousUserId,SellerUserId,PreviousHasAssignment,HasAssignment from #moves;
            select @operation;
            """);
        write.Parameters.AddWithValue("@reason",x.Reason?.Trim()??"");
        write.Parameters.AddWithValue("@actor",actor);
        var id=(long)(await write.ExecuteScalarAsync())!;

        using var verify=Command("""
            insert #after
            select h.SourceDataset,h.SourceRow,h.ColumnKey,h.Amount
            from dbo.fn_CommercialMovements(@first,dateadd(day,1,@cutoff),@effective,0) h
            join #moves m on m.ClientId=h.PortfolioClientId;
            create unique clustered index IX_After on #after(SourceDataset,SourceRow);
            select coalesce(sum(b.Amount),0),coalesce(sum(coalesce(a.Amount,b.Amount)),0),
                convert(bit,case when count_big(m.ClientId)=count_big(a.SourceRow) and
                    count_big(case when a.Amount<>b.Amount then 1 end)=0 then 1 else 0 end)
            from #before b left join #after a on a.SourceDataset=b.SourceDataset and a.SourceRow=b.SourceRow
            left join #moves m on m.ClientId=b.PortfolioClientId;
            """);
        verify.Parameters.AddWithValue("@first",first.ToDateTime(TimeOnly.MinValue));
        verify.Parameters.AddWithValue("@cutoff",x.Cutoff.ToDateTime(TimeOnly.MinValue));
        decimal original,adjusted;
        using(var sums=await verify.ExecuteReaderAsync())
        {
            await sums.ReadAsync();original=sums.GetDecimal(0);adjusted=sums.GetDecimal(1);
            if(!sums.GetBoolean(2)||original!=adjusted)
                return Results.Conflict(new{message="Los movimientos o el total de ventas cambiaron durante la simulación. La operación no se aplicó."});
        }

        if (preview)
        {
            using var summarize=Command("""
                with events as (
                    select p.SellerUserId UserId,1 PreviousCount,case when m.ClientId is null then 1 else 0 end Kept,
                           0 Gained,case when m.ClientId is null then 0 else 1 end Lost,
                           0 PreviousAmount,0 GainAmount,0 LostAmount
                    from dbo.fn_CommercialPortfolio(@effective) p
                    left join #moves m on m.ClientId=p.ClientId
                    union all
                    select SellerUserId,0,0,1,0,0,0,0 from #moves
                    union all
                    select try_convert(int,substring(b.ColumnKey,6,20)),0,0,0,0,b.Amount,0,
                           case when b.ColumnKey<>a.ColumnKey then b.Amount else 0 end
                    from #before b
                    left join #after a
                      on a.SourceDataset=b.SourceDataset and a.SourceRow=b.SourceRow
                    where b.Category='LICORES' and (b.ColumnKey like 'USER:%' or b.ColumnKey in('UNASSIGNED','BRAND:OTROS'))
                    union all
                    select try_convert(int,substring(a.ColumnKey,6,20)),0,0,0,0,0,a.Amount,0
                    from #before b
                    join #after a
                      on a.SourceDataset=b.SourceDataset and a.SourceRow=b.SourceRow
                    where b.ColumnKey<>a.ColumnKey
                )
                select coalesce(u.UserName,N'Sin cartera'),sum(PreviousCount),sum(Kept),sum(Gained),sum(Lost),
                       sum(PreviousAmount),sum(GainAmount),sum(LostAmount)
                from events e left join dbo.Users u on u.Id=e.UserId group by e.UserId,u.UserName order by 1
                """);
            using var r=await summarize.ExecuteReaderAsync();
            var rows=new List<PortfolioImpact>();
            while(await r.ReadAsync())
            {
                var previous=r.GetInt32(1); var gained=r.GetInt32(3); var lost=r.GetInt32(4);
                var before=r.GetDecimal(5); var gain=r.GetDecimal(6); var loss=r.GetDecimal(7);
                rows.Add(new(r.GetString(0),previous,r.GetInt32(2),gained,lost,previous+gained-lost,before,gain,loss,before+gain-loss));
            }
            await r.CloseAsync();
            await tx.RollbackAsync();
            return Measured(h,timer,connection,new {rows,totalBefore=original,totalAfter=adjusted});
        }
        await tx.CommitAsync();
        return Measured(h,timer,connection,new {id});

        SqlCommand Command(string sql)
        {
            var cmd=new SqlCommand(sql,c,tx);
            cmd.Parameters.AddWithValue("@effective",x.EffectiveDate.ToDateTime(TimeOnly.MinValue));
            cmd.Parameters.Add("@reverses",SqlDbType.BigInt).Value=(object?)reverses??DBNull.Value;
            return cmd;
        }
    }

    private static IResult Measured<T>(HttpContext h,Stopwatch timer,TimeSpan connection,T value)
    {
        if(!h.RequestServices.GetRequiredService<IWebHostEnvironment>().IsDevelopment())return Results.Ok(value);
        var beforeJson=timer.Elapsed;
        var json=JsonSerializer.SerializeToUtf8Bytes(value,Json);
        h.Response.Headers["Server-Timing"]=FormattableString.Invariant(
            $"connection;dur={connection.TotalMilliseconds:F2}, sql;dur={(beforeJson-connection).TotalMilliseconds:F2}, json;dur={(timer.Elapsed-beforeJson).TotalMilliseconds:F2}");
        return Results.Bytes(json,"application/json; charset=utf-8");
    }

    private static readonly string[] AccessRights=["Read","Transfer","Import","Confirm","Reverse"];
    private static async Task<HashSet<string>> Permissions(string cs,HttpContext h)
    {
        if(h.User.IsInRole("Admin"))return [..AccessRights];
        await using var c=await Open(cs);
        using var cmd=new SqlCommand("""
            select p.Permission from CommercialPortfolioPermissions p join Users u on u.Id=p.UserId and u.Active=1
            where p.UserId=@id
            """,c);
        cmd.Parameters.AddWithValue("@id",Actor(h));
        using var r=await cmd.ExecuteReaderAsync();
        var granted=new HashSet<string>(StringComparer.Ordinal);
        while(await r.ReadAsync())granted.Add(r.GetString(0));
        return granted;
    }

    private static bool MatchesDate(object? value,DateOnly effectiveDate)
        => value is DateTime timestamp ? DateOnly.FromDateTime(timestamp)==effectiveDate
            : DateOnly.TryParseExact(value?.ToString(),"yyyy-MM-dd",out var date)&&date==effectiveDate;

    internal static DateOnly Today() => DateOnly.FromDateTime(DateTime.UtcNow.AddHours(-5));
    private static int Actor(HttpContext h) => int.Parse(h.User.FindFirst("uid")!.Value);
    private static int? NullableInt(SqlDataReader r,int i) => r.IsDBNull(i)?null:r.GetInt32(i);
    private static async Task<SqlConnection> Open(string cs)
    {
        var c=new SqlConnection(cs);
        try { await c.OpenAsync(); return c; }
        catch { await c.DisposeAsync(); throw; }
    }
}

public sealed record PortfolioMove(int ClientId,int? SellerUserId,int? PreviousUserId,bool? HasAssignment=null,bool? PreviousHasAssignment=null);
public sealed record PortfolioRequest(DateOnly EffectiveDate,string? Reason,DateOnly Cutoff,List<PortfolioMove> Changes,DateOnly? From=null,bool Confirmed=false);
public sealed record PortfolioReverse(DateOnly EffectiveDate,string Reason);
public sealed record PortfolioImpact(string Seller,int Previous,int Kept,int Gained,int Lost,int NewCount,decimal Before,decimal Gain,decimal Loss,decimal After);
public sealed record CommercialRule(string? Source,string? SellerCode,string? Target,string? Reason);
