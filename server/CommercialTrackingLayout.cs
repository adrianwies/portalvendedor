using System.Data;
using System.Text.Json;
using Microsoft.Data.SqlClient;

public static class CommercialTrackingLayout
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    // A commercial category takes precedence. Only seller columns and seller-attributed
    // Licores already grouped in Otros can be moved by the presentation settings.
    internal const string MovementProjection = """
        left join openjson(@layout) with(UserId int '$.userId', InOthers bit '$.inOthers') layout
          on layout.UserId=case when m.ColumnKey like 'USER:%' then try_convert(int,substring(m.ColumnKey,6,20))
                              when m.ColumnKey='BRAND:OTROS' and m.Category='LICORES' then m.OriginalUserId end
        cross apply (values(case
            when (@layoutOwn=-1 or @layoutOwn=m.OriginalUserId)
                 and layout.InOthers is not null and m.ColumnKey='BRAND:OTROS' and m.Category='LICORES'
                then concat('USER:',layout.UserId)
            when @layoutOwn=0 and layout.InOthers=1 and m.ColumnKey like 'USER:%' then 'BRAND:OTROS'
            when @layoutOwn=0 and layout.InOthers=0 and m.ColumnKey='BRAND:OTROS' and m.Category='LICORES'
                then concat('USER:',layout.UserId)
            else m.ColumnKey end)) display(ColumnKey)
        """;

    internal static async Task<Layout> Read(SqlConnection c,SqlTransaction? tx=null,int? version=null)
    {
        using var cmd=new SqlCommand("""
            select top 1 Id,LayoutJson from dbo.CommercialTrackingLayoutVersions
            where @version is null or Id=@version order by Id desc
            """,c,tx);
        cmd.Parameters.Add("@version",SqlDbType.Int).Value=(object?)version??DBNull.Value;
        using var r=await cmd.ExecuteReaderAsync();
        if(await r.ReadAsync())return new(r.GetInt32(0),r.GetString(1));
        return new(version is null or 0?0:-1,"[]");
    }

    internal static void Bind(SqlCommand command,Layout layout,int own)
    {
        command.Parameters.Add("@layout",SqlDbType.NVarChar,-1).Value=layout.Json;
        command.Parameters.Add("@layoutOwn",SqlDbType.Int).Value=own;
    }

    public static void MapCommercialTrackingLayout(this WebApplication app,string cs)
    {
        var group=app.MapGroup("/api/commercial-tracking-layout").RequireAuthorization(p=>p.RequireRole("Admin"));
        group.MapGet("/",async()=>{
            await using var c=new SqlConnection(cs);await c.OpenAsync();
            var layout=await Read(c);
            var preferred=layout.Items.ToDictionary(x=>x.UserId);
            using var cmd=new SqlCommand("""
                select u.Id,u.UserName,u.Active,coalesce(string_agg(convert(nvarchar(max),s.SellerCode),', '),'')
                from dbo.Users u left join dbo.UserSellerCodes s on s.UserId=u.Id
                where u.Role='Seller' group by u.Id,u.UserName,u.Active order by u.UserName,u.Id;
                select top 30 v.Id,v.ChangedAt,u.UserName,v.LayoutJson
                from dbo.CommercialTrackingLayoutVersions v join dbo.Users u on u.Id=v.ChangedByUserId order by v.Id desc;
                """,c);
            using var r=await cmd.ExecuteReaderAsync();
            var sellers=new List<object>();
            while(await r.ReadAsync())
            {
                var id=r.GetInt32(0);
                var preference=preferred.GetValueOrDefault(id);
                sellers.Add(new{id,name=r.GetString(1),active=r.GetBoolean(2),codes=r.GetString(3),
                    inOthers=preference?.InOthers,position=preference?.Position});
            }
            await r.NextResultAsync();
            var history=new List<object>();
            while(await r.ReadAsync())history.Add(new{version=r.GetInt32(0),at=r.GetDateTime(1),actor=r.GetString(2),
                items=JsonSerializer.Deserialize<Preference[]>(r.GetString(3),Json)});
            return Results.Ok(new{version=layout.Version,sellers,history});
        });
        group.MapPut("/",async(LayoutUpdate input,HttpContext h)=>{
            if(input.Items is null || input.Items.Length>2000 ||
                input.Items.Select(x=>x.UserId).Distinct().Count()!=input.Items.Length)
                return Results.BadRequest(new{message="Revisa los vendedores duplicados o inválidos."});
            var items=input.Items.Select((x,i)=>x with {Position=i}).ToArray();
            await using var c=new SqlConnection(cs);await c.OpenAsync();
            await using var tx=(SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable);
            using var save=new SqlCommand("""
                declare @current int=(select isnull(max(Id),0) from dbo.CommercialTrackingLayoutVersions with(updlock,holdlock));
                if @current<>@expected begin select -1;return;end;
                if exists(select 1 from openjson(@json) with(UserId int '$.userId') j
                  where not exists(select 1 from dbo.Users where Id=j.UserId and Role='Seller'))
                  begin select -2;return;end;
                insert dbo.CommercialTrackingLayoutVersions(LayoutJson,ChangedByUserId)
                  output inserted.Id values(@json,@actor);
                """,c,tx);
            save.Parameters.AddWithValue("@expected",input.Version);
            save.Parameters.Add("@json",SqlDbType.NVarChar,-1).Value=JsonSerializer.Serialize(items,Json);
            save.Parameters.AddWithValue("@actor",int.Parse(h.User.FindFirst("uid")!.Value));
            var version=(int)(await save.ExecuteScalarAsync())!;
            if(version==-1)return Results.Conflict(new{message="Otra persona guardó cambios. Recarga antes de continuar."});
            if(version==-2)return Results.BadRequest(new{message="Un vendedor cambió de perfil. Recarga la lista."});
            await tx.CommitAsync();
            return Results.Ok(new{version});
        });
    }

    internal sealed record Layout(int Version,string Json)
    {
        public Preference[] Items=>JsonSerializer.Deserialize<Preference[]>(Json,CommercialTrackingLayout.Json)??[];
    }
    public sealed record Preference(int UserId,bool? InOthers,int Position);
    public sealed record LayoutUpdate(int Version,Preference[] Items);
}
