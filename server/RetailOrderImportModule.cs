using System.Data;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using ExcelDataReader;
using Microsoft.Data.SqlClient;

namespace UniversityDemo.RetailImports;

public static class RetailOrderImportModule
{
    static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static IEndpointRouteBuilder MapRetailOrderImportEndpoints(this IEndpointRouteBuilder app, string connectionString)
    {
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
        var group = app.MapGroup("/api/retail-import").RequireAuthorization();

        group.MapGet("/formats", async (HttpContext h) =>
        {
            await using var c = await Open(connectionString);
            await using var q = new SqlCommand("""
                select f.Id,f.Name,f.Retailer,f.DetectionPatternsJson,f.HeaderAliasesJson,f.ReadingRulesJson,
                    f.PriceIncludesTax,f.Active,f.UpdatedAt,codes.SellerCodes
                from RetailImportFormats f outer apply (
                    select string_agg(convert(varchar(max),SellerCode),', ') within group(order by SellerCode) SellerCodes
                    from (select distinct SellerCode from RetailLocationMappings
                          where @admin=1 and FormatId=f.Id and Active=1 and nullif(SellerCode,'') is not null) commercial
                ) codes order by f.Retailer,f.Name
                """, c);
            Add(q,"@admin",h.User.IsInRole("Admin"));
            await using var r = await q.ExecuteReaderAsync(); var rows = new List<object>();
            while (await r.ReadAsync()) rows.Add(new { id=r.GetInt32(0),name=r.GetString(1),retailer=r.GetString(2),detectionPatterns=Parse(r.GetString(3)),headerAliases=Parse(r.GetString(4)),readingRules=Parse(r.GetString(5)),priceIncludesTax=r.GetBoolean(6),active=r.GetBoolean(7),updatedAt=r.GetDateTime(8),retailCode=r.IsDBNull(9)?null:r.GetString(9) });
            return Results.Ok(rows);
        });

        group.MapPost("/formats", async (FormatInput x, HttpContext h) =>
        {
            if (!h.User.IsInRole("Admin")) return Results.Forbid();
            if (string.IsNullOrWhiteSpace(x.Name)||string.IsNullOrWhiteSpace(x.Retailer)||x.HeaderAliases.ValueKind!=JsonValueKind.Object) return Results.BadRequest(new{message="Nombre, supermercado y encabezados son obligatorios."});
            await using var c=await Open(connectionString); await using var q=new SqlCommand(@"insert RetailImportFormats(Name,Retailer,DetectionPatternsJson,HeaderAliasesJson,ReadingRulesJson,PriceIncludesTax,Active,CreatedBy,UpdatedBy) output inserted.Id values(@n,@r,@d,@h,@rr,@tax,@a,@u,@u)",c);
            Add(q,"@n",x.Name.Trim());Add(q,"@r",x.Retailer.Trim().ToUpperInvariant());Add(q,"@d",RawOr(x.DetectionPatterns,"[]"));Add(q,"@h",x.HeaderAliases.GetRawText());Add(q,"@rr",RawOr(x.ReadingRules,"{}"));Add(q,"@tax",x.PriceIncludesTax);Add(q,"@a",x.Active);Add(q,"@u",UserId(h));
            try{return Results.Ok(new{id=Convert.ToInt32(await q.ExecuteScalarAsync())});} catch(SqlException ex) when(ex.Number is 2601 or 2627){return Results.Conflict(new{message="Ya existe un formato con este nombre."});}
        });

        group.MapPut("/formats/{id:int}", async (int id,FormatInput x,HttpContext h) =>
        {
            if (!h.User.IsInRole("Admin")) return Results.Forbid();
            if (string.IsNullOrWhiteSpace(x.Name)||string.IsNullOrWhiteSpace(x.Retailer)||x.HeaderAliases.ValueKind!=JsonValueKind.Object) return Results.BadRequest(new{message="Nombre, supermercado y encabezados son obligatorios."});
            await using var c=await Open(connectionString);await using var q=new SqlCommand(@"update RetailImportFormats set Name=@n,Retailer=@r,DetectionPatternsJson=@d,HeaderAliasesJson=@h,ReadingRulesJson=@rr,PriceIncludesTax=@tax,Active=@a,UpdatedBy=@u,UpdatedAt=sysutcdatetime() where Id=@id",c);
            Add(q,"@id",id);Add(q,"@n",x.Name.Trim());Add(q,"@r",x.Retailer.Trim().ToUpperInvariant());Add(q,"@d",RawOr(x.DetectionPatterns,"[]"));Add(q,"@h",x.HeaderAliases.GetRawText());Add(q,"@rr",RawOr(x.ReadingRules,"{}"));Add(q,"@tax",x.PriceIncludesTax);Add(q,"@a",x.Active);Add(q,"@u",UserId(h));
            try{return await q.ExecuteNonQueryAsync()==0?Results.NotFound():Results.NoContent();}
            catch(SqlException ex) when(ex.Number is 2601 or 2627){return Results.Conflict(new{message="Ya existe un formato con este nombre."});}
        });

        group.MapPost("/preview-format", async (HttpRequest request,HttpContext h) =>
        {
            if (!h.User.IsInRole("Admin")) return Results.Forbid();
            var form=await request.ReadFormAsync();var file=form.Files.FirstOrDefault();if(file is null)return Results.BadRequest(new{message="Selecciona un Excel."});
            try
            {
                var sheets=ReadWorkbook(file);
                if(form["mode"]=="inspect")
                    return Results.Ok(new{file=file.FileName,sheets=sheets.Take(8).Select(sheet=>new{
                        name=sheet.Name,rows=sheet.Rows.Take(200).Select(row=>row.Take(100).Select(cell=>cell.Length>240?cell[..240]:cell))
                    })});
                var draft=JsonSerializer.Deserialize<FormatInput>(form["configuration"].ToString(),Json);
                if(draft is null)return Results.BadRequest(new{message="Completa la configuración antes de probar el archivo."});
                var format=ReadFormat(0,draft.Name,draft.Retailer,RawOr(draft.DetectionPatterns,"[]"),RawOr(draft.HeaderAliases,"{}"),RawOr(draft.ReadingRules,"{}"),draft.PriceIncludesTax);
                if(form.TryGetValue("sheet",out var selectedSheet))
                {
                    sheets=sheets.Where(sheet=>sheet.Name==selectedSheet.ToString()).ToList();
                    if(int.TryParse(form["headerRow"],out var row)&&row>0&&format.FixedColumns.Count==0)
                        sheets=sheets.Select(sheet=>new Sheet(sheet.Name,sheet.Rows.Skip(row-1).ToList())).ToList();
                }
                var assessment=AssessFormats(sheets,[format]).Single();
                var orders=assessment.Missing.Count==0
                    ? sheets.Where(sheet=>sheet.Rows.Count>0).SelectMany(sheet=>format.FixedColumns.Count>0?ParseFixed(sheet,format):ParseHeaderMapped(sheet,format)).ToList()
                    : new List<Order>();
                var lines=orders.SelectMany(order=>order.Lines).ToList();
                if(int.TryParse(form["formatId"],out var mappingFormatId)&&mappingFormatId>0&&lines.Any(line=>IsPackPending(line.MatchMethod)))
                {
                    await using var lookup=await Open(connectionString);
                    foreach(var line in lines.Where(line=>IsPackPending(line.MatchMethod)))
                        await MatchLine(lookup,null,format with {Id=mappingFormatId},line);
                }
                decimal? Gross(IEnumerable<Line> items)=>items.Any()&&items.All(line=>line.UnitPrice.HasValue&&!IsPackPending(line.MatchMethod))
                    ?items.Sum(line=>line.Quantity*line.UnitPrice!.Value):null;
                decimal? Net(decimal? grossAmount)=>grossAmount/(1+format.TaxRate);
                var gross=Gross(lines);
                var net=Net(gross);
                return Results.Ok(new{file=file.FileName,recognized=assessment.Score>0,missing=assessment.Missing,orders=orders.Count,distinctOrders=orders.Select(order=>order.Number).Distinct(StringComparer.OrdinalIgnoreCase).Count(),lines=lines.Count,
                    retailCodes=lines.Select(line=>line.ExternalCode).Where(code=>code.Length>0).Distinct(StringComparer.OrdinalIgnoreCase).Count(),
                    destinations=orders.Select(order=>order.DestinationCode.Length>0?order.DestinationCode:order.DestinationName).Where(destination=>destination.Length>0).Distinct(StringComparer.OrdinalIgnoreCase).Count(),
                    net,tax=gross-net,total=gross,taxRate=format.TaxRate,pendingConversions=lines.Count(line=>IsPackPending(line.MatchMethod)),
                    interpreted=orders.Take(50).Select(order=>new{number=order.Number,client=order.Client,destination=order.DestinationName.Length>0?order.DestinationName:order.DestinationCode,
                        products=order.Lines.Count,net=Net(Gross(order.Lines)),
                        lines=order.Lines.Select(line=>new{code=line.ExternalCode,description=line.Description,quantity=line.SourceQuantity,
                            uom=line.SourceUom,unitPrice=IsPackPending(line.MatchMethod)?null:Net(line.UnitPrice),
                            net=IsPackPending(line.MatchMethod)?null:Net(line.Quantity*line.UnitPrice),conversionPending=IsPackPending(line.MatchMethod)})}),
                    sheets=sheets.Select(s=>new{name=s.Name,rows=s.Rows.Take(5)})});
            }
            catch (RetailSampleException ex) { return Results.BadRequest(new{message=ex.Message}); }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                return Results.BadRequest(new{message="No se pudo leer el archivo con esta configuración. Revisa el Excel y las reglas de lectura."});
            }
        }).DisableAntiforgery();

        group.MapPost("/analyze",async(HttpRequest request,HttpContext h)=>
        {
            var form=await request.ReadFormAsync();if(form.Files.Count==0)return Results.BadRequest(new{message="Selecciona al menos un Excel."});await using var c=await Open(connectionString);var formats=await LoadFormats(c);var result=new List<object>();
            foreach(var file in form.Files){try{var sheets=ReadWorkbook(file);var candidates=AssessFormats(sheets,formats).OrderByDescending(x=>x.Score).Select(x=>new{id=x.Format.Id,name=x.Format.Name,retailer=x.Format.Retailer,score=x.Score,missing=x.Missing}).ToList();result.Add(new{file=file.FileName,status=candidates.Count>0&&candidates[0].score>0?"Detected":"Unknown",recommendedFormatId=candidates.Count>0&&candidates[0].score>0?(int?)candidates[0].id:null,candidates,sheets=sheets.Select(s=>new{name=s.Name,rows=s.Rows.Take(10)})});}catch(Exception ex){result.Add(new{file=file.FileName,status="Invalid",message=ex.Message});}}
            return Results.Ok(result);
        }).DisableAntiforgery();

        group.MapPost("/mappings/products/upload",async(HttpRequest request,HttpContext h)=>
        {
            if(!h.User.IsInRole("Admin"))return Results.Forbid();var form=await request.ReadFormAsync();var file=form.Files.FirstOrDefault();if(file is null||!int.TryParse(form["formatId"],out var formatId))return Results.BadRequest(new{message="Selecciona formato y archivo de equivalencias."});
            var sheet=ReadWorkbook(file).FirstOrDefault();if(sheet is null||sheet.Rows.Count<2)return Results.BadRequest(new{message="El Excel no contiene filas."});var headers=sheet.Rows[0].Select(Normalize).ToList();int At(params string[] names)=>headers.FindIndex(x=>names.Select(Normalize).Contains(x));int code=At("Código externo","ExternalCode","SKU"),ean=At("EAN","UPC"),presentation=At("Presentación","Presentation","Pack"),product=At("Código interno","ProductCode","Código producto");if(product<0||(code<0&&ean<0))return Results.BadRequest(new{message="Se requieren Código interno y Código externo o EAN."});
            var saved=0;var errors=new List<object>();await using var c=await Open(connectionString);for(var i=1;i<sheet.Rows.Count;i++){var row=sheet.Rows[i];string Get(int p)=>p>=0&&p<row.Count?row[p].Trim():"";var internalCode=Get(product);var externalCode=Get(code);var externalEan=Get(ean);if(string.IsNullOrWhiteSpace(internalCode)&&string.IsNullOrWhiteSpace(externalCode)&&string.IsNullOrWhiteSpace(externalEan))continue;try{await UpsertProductMapping(c,formatId,externalCode,externalEan,Get(presentation),internalCode,UserId(h));saved++;}catch(Exception ex){errors.Add(new{row=i+1,externalCode,message=Clean(ex.Message)});}}return Results.Ok(new{saved,errors});
        }).DisableAntiforgery();

        group.MapGet("/mappings/products/template",async(int formatId,HttpContext h)=>
        {
            if(!h.User.IsInRole("Admin"))return Results.Forbid();await using var c=await Open(connectionString);await using var q=new SqlCommand("select Name,Retailer from RetailImportFormats where Id=@id",c);Add(q,"@id",formatId);await using var r=await q.ExecuteReaderAsync();if(!await r.ReadAsync())return Results.NotFound();var name=r.GetString(0);var retailer=r.GetString(1);var bytes=BuildMappingTemplate(name,retailer);return Results.File(bytes,"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",$"Plantilla_equivalencias_{SafeFileName(retailer)}.xlsx");
        });

        group.MapGet("/mappings/products",async(int? formatId,string? search,HttpContext h)=>
        {
            if(!h.User.IsInRole("Admin"))return Results.Forbid();await using var c=await Open(connectionString);await using var q=new SqlCommand(@"select m.Id,m.FormatId,f.Name,f.Retailer,m.ExternalCode,m.Ean,m.Presentation,m.ProductCode,p.Description,m.Active,m.UpdatedAt from RetailProductMappings m join RetailImportFormats f on f.Id=m.FormatId join Products p on p.Code=m.ProductCode where (@f is null or m.FormatId=@f) and (@s='' or m.ExternalCode like @like or m.Ean like @like or m.ProductCode like @like or p.Description like @like) order by m.Active desc,m.UpdatedAt desc",c);Add(q,"@f",(object?)formatId??DBNull.Value);Add(q,"@s",search?.Trim()??"");Add(q,"@like",$"%{search?.Trim()??""}%");await using var r=await q.ExecuteReaderAsync();var rows=new List<object>();while(await r.ReadAsync())rows.Add(new{id=r.GetInt32(0),formatId=r.GetInt32(1),format=r.GetString(2),retailer=r.GetString(3),externalCode=r.GetString(4),ean=r.GetString(5),presentation=r.GetString(6),productCode=r.GetString(7),product=r.GetString(8),active=r.GetBoolean(9),updatedAt=r.GetDateTime(10)});return Results.Ok(rows);
        });
        group.MapGet("/mappings/products/pending",async(int? formatId,HttpContext h)=>
        {
            if(!h.User.IsInRole("Admin"))return Results.Forbid();
            await using var connection=await Open(connectionString);
            await using var command=new SqlCommand("""
                select min(l.Id),o.FormatId,l.ExternalCode,l.Ean,l.Presentation,max(l.Description)
                from RetailImportLines l join RetailImportOrders o on o.Id=l.ImportOrderId
                where (@format is null or o.FormatId=@format) and l.MatchStatus in ('Pending','Ambiguous')
                and (l.ExternalCode<>'' or l.Ean<>'')
                and not exists(select 1 from RetailProductMappings m where m.FormatId=o.FormatId and m.Active=1
                    and ((m.ExternalCode<>'' and m.ExternalCode=l.ExternalCode)
                         or (m.Ean<>'' and m.Ean=l.Ean and (m.Presentation=l.Presentation or m.Presentation=''))))
                group by o.FormatId,l.ExternalCode,l.Ean,l.Presentation
                order by o.FormatId,l.ExternalCode,l.Ean,l.Presentation
                """,connection);
            Add(command,"@format",(object?)formatId??DBNull.Value);
            await using var reader=await command.ExecuteReaderAsync();
            var rows=new List<object>();
            while(await reader.ReadAsync())rows.Add(new{id=reader.GetInt64(0),formatId=reader.GetInt32(1),
                externalCode=reader.GetString(2),ean=reader.GetString(3),presentation=reader.GetString(4),product=reader.GetString(5),pending=true,active=false});
            return Results.Ok(rows);
        });
        group.MapPost("/mappings/products",async(ProductMappingEditInput x,HttpContext h)=>
        {if(!h.User.IsInRole("Admin"))return Results.Forbid();await using var c=await Open(connectionString);await UpsertProductMapping(c,x.FormatId,x.ExternalCode,x.Ean,x.Presentation,x.ProductCode,UserId(h));return Results.NoContent();});
        group.MapPut("/mappings/products/{id:int}",async(int id,ProductMappingEditInput x,HttpContext h)=>
        {if(!h.User.IsInRole("Admin"))return Results.Forbid();await using var c=await Open(connectionString);await using var tx=await c.BeginTransactionAsync();await using(var exists=new SqlCommand("if not exists(select 1 from RetailProductMappings where Id=@id) throw 51000,'Equivalencia no encontrada.',1",c,(SqlTransaction)tx)){Add(exists,"@id",id);await exists.ExecuteNonQueryAsync();}await UpsertProductMapping(c,x.FormatId,x.ExternalCode,x.Ean,x.Presentation,x.ProductCode,UserId(h),(SqlTransaction)tx,id);await tx.CommitAsync();return Results.NoContent();});
        group.MapDelete("/mappings/products/{id:int}",async(int id,HttpContext h)=>
        {if(!h.User.IsInRole("Admin"))return Results.Forbid();await using var c=await Open(connectionString);await using var q=new SqlCommand("update RetailProductMappings set Active=0,UpdatedAt=sysutcdatetime() where Id=@id",c);Add(q,"@id",id);return await q.ExecuteNonQueryAsync()==0?Results.NotFound():Results.NoContent();});

        group.MapGet("/mappings/locations",async(int? formatId,HttpContext h)=>
        {
            if(!h.User.IsInRole("Admin"))return Results.Forbid();await using var c=await Open(connectionString);await using var q=new SqlCommand(@"select m.Id,m.FormatId,f.Name,m.ExternalClient,m.ExternalDestinationCode,m.ExternalDestinationName,m.ClientId,c.Code,c.Name,m.DeliveryAddress,isnull(m.SellerCode,''),m.Active,m.UpdatedAt from RetailLocationMappings m join RetailImportFormats f on f.Id=m.FormatId join Clients c on c.Id=m.ClientId where (@f is null or m.FormatId=@f) order by m.UpdatedAt desc",c);Add(q,"@f",(object?)formatId??DBNull.Value);await using var r=await q.ExecuteReaderAsync();var rows=new List<object>();while(await r.ReadAsync())rows.Add(new{id=r.GetInt32(0),formatId=r.GetInt32(1),format=r.GetString(2),externalClient=r.GetString(3),destinationCode=r.GetString(4),destination=r.GetString(5),clientId=r.GetInt32(6),clientCode=r.GetString(7),client=r.GetString(8),deliveryAddress=r.GetString(9),sellerCode=r.GetString(10),active=r.GetBoolean(11),updatedAt=r.GetDateTime(12)});return Results.Ok(rows);
        });
        group.MapPost("/mappings/locations", (LocationEditInput input,HttpContext h)=>SaveLocation(connectionString,null,input,h));
        group.MapPut("/mappings/locations/{id:int}", (int id,LocationEditInput input,HttpContext h)=>SaveLocation(connectionString,id,input,h));
        group.MapDelete("/mappings/locations/{id:int}",async(int id,HttpContext h)=>
        {if(!h.User.IsInRole("Admin"))return Results.Forbid();await using var c=await Open(connectionString);await using var q=new SqlCommand("update RetailLocationMappings set Active=0,UpdatedAt=sysutcdatetime() where Id=@id",c);Add(q,"@id",id);return await q.ExecuteNonQueryAsync()==0?Results.NotFound():Results.NoContent();});

        group.MapPost("/upload", async (HttpRequest request,HttpContext h) =>
        {
            if (!(h.User.IsInRole("Admin")||h.User.IsInRole("Seller"))) return Results.Forbid();
            var form=await request.ReadFormAsync();if(form.Files.Count==0)return Results.BadRequest(new{message="Selecciona al menos un archivo Excel."});
            if(form.Files.Count>20)return Results.BadRequest(new{message="Se permiten hasta 20 archivos por importación."});
            int? forcedFormatId=int.TryParse(form["formatId"],out var selectedFormat)?selectedFormat:null;
            var results=new List<object>();
            foreach(var file in form.Files)
            {
                try { results.Add(await ImportFile(file,UserId(h),connectionString,forcedFormatId)); }
                catch(Exception ex) { results.Add(new{file=file.FileName,status="Failed",message=ex.Message}); }
            }
            return Results.Ok(results);
        }).DisableAntiforgery();

        group.MapGet("/history",async(HttpContext h)=>
        {
            await using var c=await Open(connectionString);var where=h.User.IsInRole("Admin")?"":"where i.UploadedBy=@u";
            await using var q=new SqlCommand($@"select top 100 i.Id,i.FileName,i.Status,i.CreatedAt,u.UserName,count(distinct o.Id),sum(case when o.Status='DraftCreated' then 1 else 0 end) from RetailImports i join Users u on u.Id=i.UploadedBy left join RetailImportOrders o on o.ImportId=i.Id {where} group by i.Id,i.FileName,i.Status,i.CreatedAt,u.UserName order by i.CreatedAt desc",c);if(!h.User.IsInRole("Admin"))Add(q,"@u",UserId(h));
            await using var r=await q.ExecuteReaderAsync();var rows=new List<object>();while(await r.ReadAsync())rows.Add(new{id=r.GetInt64(0),fileName=r.GetString(1),status=r.GetString(2),createdAt=r.GetDateTime(3),user=r.GetString(4),orders=r.GetInt32(5),drafts=r.IsDBNull(6)?0:r.GetInt32(6)});return Results.Ok(rows);
        });

        group.MapGet("/history-page",async(string? q,string? state,int? days,int? page,HttpContext h)=>
        {
            const int pageSize=5;
            await using var c=await Open(connectionString);
            await using var query=new SqlCommand($"""
                select i.Id,i.FileName,i.Status,i.CreatedAt,u.UserName,
                       count(o.Id) Orders,
                       sum(case when outcome.State='Issued' then 1 else 0 end) Emitted,
                       sum(case when outcome.State in ('Issued','Demand','DemandLegacy') then 1 else 0 end) Resolved,
                       sum(case when outcome.State in ('Review','Retry','Audit') then 1 else 0 end) NeedsReview,
                       count(case when o.Id is not null and (outcome.State in ('Prepare','Ready','Retry')
                            or (outcome.State='Review' and (draft.Id is null or tracked.Accessible=1))) then 1 end) Actionable
                into #history
                from RetailImports i join Users u on u.Id=i.UploadedBy
                left join RetailImportOrders o on o.ImportId=i.Id
                {TrackingSql("@user")}
                where (@admin=1 or i.UploadedBy=@user)
                  and (@days=0 or i.CreatedAt>=dateadd(day,-@days,sysutcdatetime()))
                  and (@q='' or convert(varchar(20),i.Id)=@q
                    or charindex(@q,i.FileName collate Latin1_General_100_CI_AI)>0
                    or exists(select 1 from RetailImportOrders match where match.ImportId=i.Id
                       and charindex(@q,match.ExternalOrderNumber collate Latin1_General_100_CI_AI)>0))
                group by i.Id,i.FileName,i.Status,i.CreatedAt,u.UserName;
                select *,case when Orders>0 and Resolved=Orders then 'completed'
                       when NeedsReview>0 or Status='Failed' then 'review' else 'progress' end as State
                into #classified from #history;
                select count(*),count(case when State='completed' then 1 end),
                       count(case when State='progress' then 1 end),count(case when State='review' then 1 end),
                       count(case when @state='' or State=@state then 1 end)
                from #classified;
                select h.Id,h.FileName,h.State,h.CreatedAt,h.UserName,h.Orders,h.Emitted,datalength(i.FileContent),h.Resolved,h.Actionable
                from #classified h join RetailImports i on i.Id=h.Id
                where @state='' or h.State=@state
                order by h.CreatedAt desc,h.Id desc offset @offset rows fetch next 5 rows only;
                """,c);
            var search=(q??"").Trim();
            if(search.StartsWith("#",StringComparison.Ordinal))search=search[1..];
            Add(query,"@q",search.Length>200?search[..200]:search);
            Add(query,"@state",state is "completed" or "progress" or "review"?state:"");
            Add(query,"@days",Math.Clamp(days??0,0,365));
            Add(query,"@offset",(Math.Clamp(page??1,1,1_000_000)-1)*pageSize);
            Add(query,"@admin",h.User.IsInRole("Admin"));Add(query,"@user",UserId(h));
            await using var reader=await query.ExecuteReaderAsync();
            await reader.ReadAsync();
            var summary=new{total=reader.GetInt32(0),completed=reader.GetInt32(1),progress=reader.GetInt32(2),review=reader.GetInt32(3),filtered=reader.GetInt32(4)};
            await reader.NextResultAsync();
            var rows=new List<object>();
            while(await reader.ReadAsync())
                rows.Add(new{id=reader.GetInt64(0),fileName=reader.GetString(1),state=reader.GetString(2),createdAt=DateTime.SpecifyKind(reader.GetDateTime(3),DateTimeKind.Utc),
                    user=reader.GetString(4),orders=reader.GetInt32(5),emitted=reader.GetInt32(6),fileBytes=Convert.ToInt64(reader.GetValue(7)),resolved=reader.GetInt32(8),canContinue=reader.GetInt32(9)>0});
            return Results.Ok(new{summary,rows,pageSize});
        });

        group.MapGet("/imports/{id:long}",async(long id,HttpContext h)=>
        {
            await using var c=await Open(connectionString);
            await using var q=new SqlCommand($"""
                select o.Id,o.Retailer,o.ExternalOrderNumber,o.ExternalClient,o.ExternalDestinationCode,
                       o.ExternalDestinationName,o.DeliveryAddress,o.IssueDate,o.Status,o.PreviousOrderId,
                       case when tracked.Accessible=1 then draft.Id end,lines.Total,lines.Matched,lines.Pending,
                       setup.LocationMapped,case when tracked.Accessible=1 and outcome.State='Issued' then actual.Id end,
                       draft.IssueState,draft.IssueMessage,case when tracked.Accessible=1 then actual.Number end,
                       coalesce(case when tracked.Accessible=1 then coalesce(actual.DeliveryAddress,draft.DeliveryAddress) end,m.DeliveryAddress),
                       coalesce(case when tracked.Accessible=1 then coalesce(actual.ClientName,dc.Name) end,mc.Name),
                       coalesce(case when tracked.Accessible=1 then (select sum(QuantityUnits*UnitPrice) from OrderItems where OrderId=actual.Id) end,lines.Amount),
                       convert(bit,case when exists(select 1 from UnmetDemand where OrderId=actual.Id) then 1 else 0 end),
                       outcome.State,case when outcome.State in ('Demand','DemandLegacy','Audit') and tracked.Accessible=1 then draft.Id end
                from RetailImportOrders o join RetailImports i on i.Id=o.ImportId
                {TrackingSql("@u")}
                left join Clients dc on dc.Id=draft.ClientId
                left join Clients mc on mc.Id=m.ClientId
                where o.ImportId=@id and (@admin=1 or i.UploadedBy=@u)
                order by o.ExternalOrderNumber,o.ExternalDestinationName,o.Id
                """,c);
            Add(q,"@id",id);Add(q,"@admin",h.User.IsInRole("Admin"));Add(q,"@u",UserId(h));
            await using var r=await q.ExecuteReaderAsync();
            var rows=new List<object>();
            while(await r.ReadAsync())
            {
                var state=r.GetString(23);
                rows.Add(new{id=r.GetInt64(0),retailer=r.GetString(1),orderNumber=r.GetString(2),client=r.GetString(3),
                    destinationCode=r.GetString(4),destination=r.GetString(5),deliveryAddress=r.GetString(6),
                    issueDate=r.IsDBNull(7)?(DateTime?)null:r.GetDateTime(7),status=r.GetString(8),
                    previousOrderId=r.IsDBNull(9)?(long?)null:r.GetInt64(9),draftId=r.IsDBNull(10)?(long?)null:r.GetInt64(10),
                    lines=r.GetInt32(11),matched=r.GetInt32(12),pending=r.GetInt32(13),locationMapped=r.GetBoolean(14),
                    convertedOrderId=r.IsDBNull(15)?(int?)null:r.GetInt32(15),demandOnly=state is "Demand" or "DemandLegacy",
                    issueState=r.IsDBNull(16)?null:r.GetString(16),issueMessage=r.IsDBNull(17)?null:r.GetString(17),
                    internalNumber=r.IsDBNull(18)?null:r.GetString(18),resolvedAddress=r.IsDBNull(19)?null:r.GetString(19),
                    resolvedClient=r.IsDBNull(20)?null:r.GetString(20),amount=r.IsDBNull(21)?(decimal?)null:r.GetDecimal(21),
                    adjusted=r.GetBoolean(22),resolution=state,demandDraftId=r.IsDBNull(24)?(long?)null:r.GetInt64(24)});
            }
            return Results.Ok(rows);
        });

        group.MapGet("/drafts/{id:long}/demand",async(long id,HttpContext h)=>
        {
            await using var c=await Open(connectionString);
            await using var q=new SqlCommand($"""
                select o.ExternalOrderNumber,draft.ConvertedAt,draft.StockConfirmedAt,e.ProductCode,e.ProductDescription,
                       e.RequestedQuantity,e.IssuedQuantity,e.UnmetQuantity,e.AvailableStock
                from RetailOrderDrafts draft join RetailImportOrders o on o.Id=draft.ImportOrderId
                outer apply ({DemandEvidenceSql}) e
                where draft.Id=@id and draft.CompletedWithoutOrder=1 and (@admin=1 or draft.CreatedBy=@u)
                order by e.ProductCode,e.Id
                """,c);
            Add(q,"@id",id);Add(q,"@admin",h.User.IsInRole("Admin"));Add(q,"@u",UserId(h));
            await using var r=await q.ExecuteReaderAsync();
            if(!await r.ReadAsync())return Results.NotFound(new{message="No encontramos el detalle de la demanda."});
            var orderNumber=r.GetString(0);
            DateTime? ReadUtc(int column)=>r.IsDBNull(column)?null:DateTime.SpecifyKind(r.GetDateTime(column),DateTimeKind.Utc);
            var closedAt=ReadUtc(1);var confirmedAt=ReadUtc(2);
            var rows=new List<object>();
            do
            {
                if(!r.IsDBNull(3))
                    rows.Add(new{code=r.GetString(3),product=r.GetString(4),requested=r.GetDecimal(5),
                        issued=r.GetDecimal(6),unmet=r.GetDecimal(7),stock=r.GetDecimal(8)});
            }while(await r.ReadAsync());
            return Results.Ok(new{orderNumber,closedAt,confirmedAt,lines=rows});
        });

        group.MapGet("/orders/{id:long}/lines",async(long id,HttpContext h)=>
        {
            await using var c=await Open(connectionString);await using var q=new SqlCommand(@"select l.Id,l.RowNumber,l.ExternalCode,l.Ean,l.Description,l.Quantity,l.UnitOfMeasure,l.Presentation,l.Pack,l.UnitPrice,l.ProductCode,l.MatchMethod,l.MatchStatus,l.Observations,l.StockAvailableUnits,(select count(*) from RetailImportLineAllocations a where a.ImportLineId=l.Id),(select isnull(sum(a.QuantityUnits),0) from RetailImportLineAllocations a where a.ImportLineId=l.Id),(select count(distinct m.ProductCode) from RetailProductMappings m where m.Active=1 and m.FormatId=o.FormatId and ((m.ExternalCode<>'' and m.ExternalCode=l.ExternalCode) or (m.Ean<>'' and m.Ean=l.Ean and (m.Presentation=l.Presentation or m.Presentation='')))) from RetailImportLines l join RetailImportOrders o on o.Id=l.ImportOrderId join RetailImports i on i.Id=o.ImportId where l.ImportOrderId=@id and (@admin=1 or i.UploadedBy=@u) order by l.RowNumber",c);Add(q,"@id",id);Add(q,"@admin",h.User.IsInRole("Admin"));Add(q,"@u",UserId(h));
            await using var r=await q.ExecuteReaderAsync();var rows=new List<object>();while(await r.ReadAsync()){var requested=r.GetDecimal(5);var assigned=r.GetDecimal(16);rows.Add(new{id=r.GetInt64(0),row=r.GetInt32(1),externalCode=r.GetString(2),ean=r.GetString(3),description=r.GetString(4),quantity=requested,uom=r.GetString(6),presentation=r.GetString(7),pack=r.IsDBNull(8)?(decimal?)null:r.GetDecimal(8),unitPrice=r.IsDBNull(9)?(decimal?)null:r.GetDecimal(9),productCode=r.IsDBNull(10)?null:r.GetString(10),matchMethod=r.IsDBNull(11)?null:r.GetString(11),matchStatus=r.GetString(12),observations=r.GetString(13),stockAvailableUnits=r.IsDBNull(14)?(decimal?)null:r.GetDecimal(14),allocationCount=r.GetInt32(15),assignedQuantity=assigned,pendingQuantity=Math.Max(0,requested-assigned),equivalentCount=r.GetInt32(17)});}return Results.Ok(rows);
        });

        group.MapGet("/lines/{id:long}/equivalents",async(long id,HttpContext h)=>
        {
            await using var c=await Open(connectionString);int format;string externalCode,ean,presentation;decimal requested;await using(var line=new SqlCommand(@"select o.FormatId,l.ExternalCode,l.Ean,l.Presentation,l.Quantity from RetailImportLines l join RetailImportOrders o on o.Id=l.ImportOrderId join RetailImports i on i.Id=o.ImportId where l.Id=@id and (@admin=1 or i.UploadedBy=@u)",c)){Add(line,"@id",id);Add(line,"@admin",h.User.IsInRole("Admin"));Add(line,"@u",UserId(h));await using var r=await line.ExecuteReaderAsync();if(!await r.ReadAsync())return Results.NotFound();format=r.GetInt32(0);externalCode=r.GetString(1);ean=r.GetString(2);presentation=r.GetString(3);requested=r.GetDecimal(4);}
            await using var q=new SqlCommand(@"select p.Code,p.Description,p.Size,p.Pack,p.StockUnits,isnull(a.QuantityUnits,0),min(m.Id),convert(bit,case when a.ProductCode is null then 0 else 1 end) from RetailProductMappings m join Products p on p.Code=m.ProductCode left join RetailImportLineAllocations a on a.ImportLineId=@id and a.ProductCode=p.Code where m.Active=1 and m.FormatId=@f and ((m.ExternalCode<>'' and m.ExternalCode=@e) or (m.Ean<>'' and m.Ean=@ean and (m.Presentation=@pr or m.Presentation=''))) group by p.Code,p.Description,p.Size,p.Pack,p.StockUnits,a.QuantityUnits,a.ProductCode order by p.Description,p.Code",c);Add(q,"@id",id);Add(q,"@f",format);Add(q,"@e",externalCode);Add(q,"@ean",ean);Add(q,"@pr",presentation);await using var reader=await q.ExecuteReaderAsync();var rows=new List<object>();decimal assigned=0;while(await reader.ReadAsync()){var pack=Math.Max(1,reader.GetInt32(3));var stock=reader.GetDecimal(4);var allocation=reader.GetDecimal(5);assigned+=allocation;rows.Add(new{code=reader.GetString(0),description=reader.GetString(1),size=reader.GetString(2),pack,stockUnits=stock,stockBoxes=Math.Floor(stock/pack),stockRemainder=stock%pack,allocationUnits=allocation,allocationBoxes=Math.Floor(allocation/pack),allocationRemainder=allocation%pack,mappingId=reader.GetInt32(6),selected=reader.GetBoolean(7)});}return Results.Ok(new{requestedQuantity=requested,assignedQuantity=assigned,pendingQuantity=Math.Max(0,requested-assigned),products=rows});
        });

        group.MapPut("/lines/{id:long}/allocations",async(long id,LineAllocationsInput x,HttpContext h)=>
        {
            if(!(h.User.IsInRole("Admin")||h.User.IsInRole("Seller")))return Results.Forbid();if(x.Items.Count==0)return Results.BadRequest(new{message="Selecciona al menos un producto equivalente."});await using var c=await Open(connectionString);await using var tx=await c.BeginTransactionAsync(IsolationLevel.Serializable);try{int format;string externalCode,ean,presentation;decimal requested;long orderId;await using(var line=new SqlCommand(@"select o.FormatId,l.ExternalCode,l.Ean,l.Presentation,l.Quantity,o.Id,l.MatchMethod from RetailImportLines l join RetailImportOrders o on o.Id=l.ImportOrderId join RetailImports i on i.Id=o.ImportId where l.Id=@id and (@admin=1 or i.UploadedBy=@u)",c,(SqlTransaction)tx)){Add(line,"@id",id);Add(line,"@admin",h.User.IsInRole("Admin"));Add(line,"@u",UserId(h));await using var r=await line.ExecuteReaderAsync();if(!await r.ReadAsync())return Results.NotFound();format=r.GetInt32(0);externalCode=r.GetString(1);ean=r.GetString(2);presentation=r.GetString(3);requested=r.GetDecimal(4);orderId=r.GetInt64(5);if(!r.IsDBNull(6)&&IsPackPending(r.GetString(6)))throw new RetailSampleException("Confirma primero el producto LC para resolver la conversión.");}var normalized=x.Items.GroupBy(i=>i.ProductCode.Trim(),StringComparer.OrdinalIgnoreCase).Select(g=>g.Last()).ToList();decimal assigned=0;var prepared=new List<(LineAllocationInput Item,decimal Units,decimal Stock)>();foreach(var item in normalized){await using var product=new SqlCommand(@"select p.Pack,p.StockUnits from Products p where p.Code=@product and exists(select 1 from RetailProductMappings m where m.Active=1 and m.ProductCode=p.Code and m.FormatId=@f and ((m.ExternalCode<>'' and m.ExternalCode=@e) or (m.Ean<>'' and m.Ean=@ean and (m.Presentation=@pr or m.Presentation=''))))",c,(SqlTransaction)tx);Add(product,"@product",item.ProductCode.Trim());Add(product,"@f",format);Add(product,"@e",externalCode);Add(product,"@ean",ean);Add(product,"@pr",presentation);await using var r=await product.ExecuteReaderAsync();if(!await r.ReadAsync())throw new InvalidOperationException($"{item.ProductCode} no es una equivalencia activa para esta línea.");var pack=r.GetInt32(0);var stock=r.GetDecimal(1);var units=item.Boxes*pack+item.Units;if(item.Boxes<0||item.Units<0||item.Boxes!=decimal.Truncate(item.Boxes)||item.Units!=decimal.Truncate(item.Units)||item.Units>=pack)throw new InvalidOperationException($"Expresa {item.ProductCode} en cajas y unidades restantes menores que su pack ({pack}).");if(units>stock)throw new InvalidOperationException($"La cantidad de {item.ProductCode} supera su stock disponible.");assigned+=units;prepared.Add((item,units,stock));}if(assigned>requested)throw new InvalidOperationException("La suma asignada supera la cantidad solicitada.");await using(var clear=new SqlCommand("delete RetailImportLineAllocations where ImportLineId=@id",c,(SqlTransaction)tx)){Add(clear,"@id",id);await clear.ExecuteNonQueryAsync();}foreach(var p in prepared){await using var save=new SqlCommand("insert RetailImportLineAllocations(ImportLineId,ProductCode,QuantityUnits,StockSnapshotUnits,CreatedBy) values(@id,@product,@quantity,@stock,@user)",c,(SqlTransaction)tx);Add(save,"@id",id);Add(save,"@product",p.Item.ProductCode.Trim());Add(save,"@quantity",p.Units);Add(save,"@stock",p.Stock);Add(save,"@user",UserId(h));await save.ExecuteNonQueryAsync();}await using(var update=new SqlCommand("update RetailImportLines set ProductCode=case when @count=1 then @product else null end,MatchMethod='Distribution',MatchStatus='Matched',Observations=case when @assigned<Quantity then concat('Asignado ',@assigned,' de ',Quantity,' unidades; el faltante se validará al emitir.') else 'Distribución completa.' end where Id=@id;update RetailImportOrders set Status=case when Status='Changed' then 'Changed' when not exists(select 1 from RetailImportLines pending where pending.ImportOrderId=@order and pending.MatchStatus<>'Matched') then 'Ready' else 'Blocked' end where Id=@order",c,(SqlTransaction)tx)){Add(update,"@count",prepared.Count);Add(update,"@product",prepared.Count==1?prepared[0].Item.ProductCode.Trim():(object)DBNull.Value);Add(update,"@assigned",assigned);Add(update,"@id",id);Add(update,"@order",orderId);await update.ExecuteNonQueryAsync();}await tx.CommitAsync();return Results.Ok(new{requestedQuantity=requested,assignedQuantity=assigned,pendingQuantity=Math.Max(0,requested-assigned)});}catch(Exception ex){await tx.RollbackAsync();return Results.BadRequest(new{message=Clean(ex.Message)});}
        });

        group.MapGet("/product-suggestions",async(long lineId,HttpContext h)=>
        {
            await using var c=await Open(connectionString);string description;await using(var q=new SqlCommand("select Description from RetailImportLines where Id=@id",c)){Add(q,"@id",lineId);description=(string?)await q.ExecuteScalarAsync()??"";}
            var tokens=Normalize(description).Split(' ',StringSplitOptions.RemoveEmptyEntries).Where(x=>x.Length>2).Distinct().Take(5).ToArray();
            await using var p=new SqlCommand("select top 100 Code,Description,Size,Pack,StockUnits,UnitPrice from Products where InCurrentStock=1 order by Description",c);await using var r=await p.ExecuteReaderAsync();var candidates=new List<(object row,int score)>();while(await r.ReadAsync()){var d=r.GetString(1);var score=tokens.Count(t=>Normalize(d).Contains(t));if(score>0)candidates.Add((new{code=r.GetString(0),description=d,size=r.GetString(2),pack=r.GetInt32(3),stockUnits=r.GetDecimal(4),unitPrice=r.GetDecimal(5),score},score));}return Results.Ok(candidates.OrderByDescending(x=>x.score).Take(8).Select(x=>x.row));
        });

        group.MapPut("/lines/{id:long}/mapping",async(long id,ProductMappingInput x,HttpContext h)=>
        {
            if (!(h.User.IsInRole("Admin")||h.User.IsInRole("Seller"))) return Results.Forbid();
            await using var c=await Open(connectionString);await using var tx=await c.BeginTransactionAsync(IsolationLevel.Serializable);try
            {
                int format,pack;long orderId;string ext,ean,pres;string? conversion;decimal? price;decimal requested,stock;await using(var q=new SqlCommand(@"select o.FormatId,o.Id,l.ExternalCode,l.Ean,l.Presentation,l.Quantity,p.Pack,p.StockUnits,l.MatchMethod,l.UnitPrice from RetailImportLines l join RetailImportOrders o on o.Id=l.ImportOrderId join RetailImports i on i.Id=o.ImportId join Products p on p.Code=@p where l.Id=@id and (@admin=1 or i.UploadedBy=@u)",c,(SqlTransaction)tx)){Add(q,"@id",id);Add(q,"@p",x.ProductCode.Trim());Add(q,"@admin",h.User.IsInRole("Admin"));Add(q,"@u",UserId(h));await using var r=await q.ExecuteReaderAsync();if(!await r.ReadAsync())return Results.NotFound();format=r.GetInt32(0);orderId=r.GetInt64(1);ext=r.GetString(2);ean=r.GetString(3);pres=r.GetString(4);requested=r.GetDecimal(5);pack=r.GetInt32(6);stock=r.GetDecimal(7);conversion=r.IsDBNull(8)?null:r.GetString(8);price=r.IsDBNull(9)?null:r.GetDecimal(9);}
                if(IsPackPending(conversion)){if(pack<=0)throw new RetailSampleException("El producto LC requiere unidades por caja válidas.");requested=PackQuantity(requested,pack,conversion);price=PackPrice(price,pack,conversion);}
                await UpsertProductMapping(c,format,ext,ean,pres,x.ProductCode.Trim(),UserId(h),(SqlTransaction)tx);
                var assigned=Math.Min(requested,stock);await using(var save=new SqlCommand(@"merge RetailImportLineAllocations t using(select @line ImportLineId,@product ProductCode)s on t.ImportLineId=s.ImportLineId and t.ProductCode=s.ProductCode when matched then update set QuantityUnits=@quantity,StockSnapshotUnits=@stock,UpdatedAt=sysutcdatetime() when not matched then insert(ImportLineId,ProductCode,QuantityUnits,StockSnapshotUnits,CreatedBy) values(@line,@product,@quantity,@stock,@user);update RetailImportLines set Quantity=@requested,UnitPrice=@price,Pack=case when @converted=1 then @pack else Pack end,ProductCode=@product,MatchMethod='Manual',MatchStatus='Matched',Observations=case when @quantity<Quantity then concat('Asignado ',@quantity,' de ',Quantity,' unidades; faltante sujeto a demanda no atendida.') else 'Equivalencia confirmada.' end where Id=@line;update RetailImportOrders set Status=case when Status='Changed' then 'Changed' when not exists(select 1 from RetailImportLines pending where pending.ImportOrderId=@order and pending.MatchStatus<>'Matched') then 'Ready' else 'Blocked' end where Id=@order",c,(SqlTransaction)tx)){Add(save,"@line",id);Add(save,"@product",x.ProductCode.Trim());Add(save,"@quantity",assigned);Add(save,"@requested",requested);Add(save,"@price",(object?)price??DBNull.Value);Add(save,"@converted",IsPackPending(conversion));Add(save,"@pack",pack);Add(save,"@stock",stock);Add(save,"@user",UserId(h));Add(save,"@order",orderId);await save.ExecuteNonQueryAsync();}
                await tx.CommitAsync();return Results.Ok(new{requestedQuantity=requested,assignedQuantity=assigned,pendingQuantity=Math.Max(0,requested-assigned),pack});
            }catch(Exception ex){await tx.RollbackAsync();return Results.BadRequest(new{message=Clean(ex.Message)});}
        });

        group.MapGet("/location-clients", async(string? q,HttpContext context)=>
        {
            if(!context.User.IsInRole("Admin"))return Results.Forbid();
            var search=q?.Trim()??"";
            if(search.Length<2)return Results.Ok(Array.Empty<object>());
            await using var connection=await Open(connectionString);
            await using var command=new SqlCommand("""
                select top 30 c.Id,c.Code,c.Name,c.Ruc from Clients c
                where charindex(@q,c.Code collate Latin1_General_100_CI_AI)>0
                   or charindex(@q,c.Name collate Latin1_General_100_CI_AI)>0
                   or charindex(@q,c.Ruc)>0
                   or exists(select 1 from RetailLocationMappings m where m.ClientId=c.Id and m.Active=1
                       and charindex(@q,m.ExternalClient collate Latin1_General_100_CI_AI)>0)
                order by c.Name,c.Id
                """,connection);
            Add(command,"@q",search);
            await using var reader=await command.ExecuteReaderAsync();
            var rows=new List<object>();
            while(await reader.ReadAsync())rows.Add(new{id=reader.GetInt32(0),code=reader.GetString(1),name=reader.GetString(2),ruc=reader.GetString(3)});
            return Results.Ok(rows);
        });

        group.MapGet("/location-clients/{id:int}/codes", async(int id,string? q,HttpContext context)=>
        {
            if(!context.User.IsInRole("Admin"))return Results.Forbid();
            await using var connection=await Open(connectionString);
            await using var command=new SqlCommand($"""
                select top 40 s.Code,s.Name,
                    convert(bit,case when {AssignedCodeSql("c","s.Code")} then 1 else 0 end)
                from Clients c cross join Sellers s
                where c.Id=@id and {AllowedCodeSql("c","s.Code")}
                  and (@q='' or charindex(@q,s.Code collate Latin1_General_100_CI_AI)>0 or charindex(@q,s.Name collate Latin1_General_100_CI_AI)>0)
                order by s.Code
                """,connection);
            Add(command,"@id",id);Add(command,"@q",q?.Trim()??"");
            await using var reader=await command.ExecuteReaderAsync();
            var rows=new List<object>();
            while(await reader.ReadAsync())rows.Add(new{code=reader.GetString(0),name=reader.GetString(1),assigned=reader.GetBoolean(2)});
            return Results.Ok(rows);
        });

        group.MapPut("/orders/{id:long}/location",async(long id,LocationMappingInput input,HttpContext context)=>
        {
            if(!context.User.IsInRole("Admin"))return Results.Forbid();
            var address=input.DeliveryAddress.Trim();
            var code=input.SellerCode.Trim();
            if(address.Length is 0 or >250)return Results.BadRequest(new{message="Completa el destino de entrega (hasta 250 caracteres)."});
            if(code.Length is 0 or >30)return Results.BadRequest(new{message="Selecciona un código comercial."});
            await using var connection=await Open(connectionString);
            await using var transaction=(SqlTransaction)await connection.BeginTransactionAsync(IsolationLevel.Serializable);
            try
            {
                string key;
                await using(var origin=new SqlCommand("""
                    select concat(upper(o.Retailer),'|',case when o.ExternalDestinationCode<>'' then upper(o.ExternalDestinationCode)
                        else concat(upper(o.ExternalClient),'|',upper(o.ExternalDestinationName)) end)
                    from RetailImportOrders o where o.Id=@id
                    """,connection,transaction))
                {
                    Add(origin,"@id",id);
                    if(await origin.ExecuteScalarAsync() is not string identity)return Results.NotFound();
                    key=identity;
                }
                await AcquireOrderLock(connection,transaction,"retail-location:"+Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(key))));
                await using var command=new SqlCommand($"""
                    if not exists(select 1 from Clients c where c.Id=@client and {AllowedCodeSql("c","@seller")})
                        throw 51000,'El cliente o el código comercial cambió. Vuelve a seleccionar un código válido.',1;
                    declare @mapping int;
                    select @mapping=m.Id from RetailImportOrders o {LocationLookupSql("o","m")} where o.Id=@id;
                    if @mapping is null
                        insert RetailLocationMappings(FormatId,ExternalClient,ExternalDestinationCode,ExternalDestinationName,ClientId,DeliveryAddress,SellerCode,Active,UpdatedBy)
                        select FormatId,ExternalClient,ExternalDestinationCode,ExternalDestinationName,@client,@address,@seller,1,@user from RetailImportOrders where Id=@id;
                    else
                        update RetailLocationMappings set ClientId=@client,DeliveryAddress=@address,SellerCode=@seller,Active=1,
                          UpdatedAt=sysutcdatetime(),UpdatedBy=@user where Id=@mapping;
                    if @mapping is not null
                        update duplicate set Active=0,UpdatedAt=sysutcdatetime(),UpdatedBy=@user
                        from RetailLocationMappings duplicate
                        join RetailImportFormats format on format.Id=duplicate.FormatId
                        join RetailImportOrders currentOrder on currentOrder.Id=@id and currentOrder.Retailer=format.Retailer
                        where duplicate.Id<>@mapping and duplicate.Active=1 and (
                            (currentOrder.ExternalDestinationCode<>'' and currentOrder.ExternalDestinationCode=duplicate.ExternalDestinationCode)
                            or (currentOrder.ExternalDestinationCode='' and duplicate.ExternalDestinationCode='' and
                                currentOrder.ExternalClient=duplicate.ExternalClient and currentOrder.ExternalDestinationName=duplicate.ExternalDestinationName));
                    select other.Id from RetailImportOrders o join RetailImportOrders other
                      on other.Retailer=o.Retailer and (
                        (o.ExternalDestinationCode<>'' and o.ExternalDestinationCode=other.ExternalDestinationCode) or
                        (o.ExternalDestinationCode='' and other.ExternalDestinationCode='' and other.ExternalClient=o.ExternalClient and other.ExternalDestinationName=o.ExternalDestinationName)
                      ) where o.Id=@id;
                    """,connection,transaction);
                Add(command,"@id",id);Add(command,"@client",input.ClientId);Add(command,"@address",address);
                Add(command,"@seller",code);Add(command,"@user",UserId(context));
                var affected=new List<long>();
                await using(var reader=await command.ExecuteReaderAsync())while(await reader.ReadAsync())affected.Add(reader.GetInt64(0));
                await transaction.CommitAsync();
                return Results.Ok(new{affected});
            }
            catch(SqlException ex) when(ex.Number is 51000 or 2601 or 2627)
            {
                return Results.Conflict(new{message=ex.Number==51000?Clean(ex.Message):"La asociación cambió. Vuelve a intentar guardarla."});
            }
        });

        group.MapPost("/drafts",async(CreateDraftsInput x,HttpContext h)=>
        {
            if (!(h.User.IsInRole("Admin")||h.User.IsInRole("Seller"))) return Results.Forbid();var made=new List<object>();var existing=new List<object>();var errors=new List<object>();await using var c=await Open(connectionString);
            foreach(var id in x.OrderIds.Distinct())try
            {
                await using var tx=await c.BeginTransactionAsync(IsolationLevel.Serializable);try
                {
                    int format;string number,client,destination,status;await using(var state=new SqlCommand("select o.FormatId,o.ExternalOrderNumber,o.ExternalClient,o.ExternalDestinationCode,o.Status from RetailImportOrders o with(updlock,holdlock) join RetailImports i on i.Id=o.ImportId where o.Id=@id and (@admin=1 or i.UploadedBy=@user)",c,(SqlTransaction)tx)){Add(state,"@id",id);Add(state,"@admin",h.User.IsInRole("Admin"));Add(state,"@user",UserId(h));await using var r=await state.ExecuteReaderAsync();if(!await r.ReadAsync())throw new InvalidOperationException("Orden detectada no encontrada.");format=r.GetInt32(0);number=r.GetString(1);client=r.GetString(2);destination=r.GetString(3);status=r.GetString(4);}await AcquireOrderLock(c,(SqlTransaction)tx,BusinessKey(format,number,client,destination));
                    long? openDraft=null;int? activeOrder=null;await using(var prior=new SqlCommand(@"select top 1 d.Id,d.ConvertedOrderId,isnull(actual.Status,''),d.CompletedWithoutOrder from RetailImportOrders source join RetailOrderDrafts d on d.ImportOrderId=source.Id left join Orders actual on actual.Id=d.ConvertedOrderId where source.FormatId=@f and source.ExternalOrderNumber=@o and source.ExternalClient=@c and source.ExternalDestinationCode=@d and d.Status in('Open','Converted') order by case when d.Status='Converted' and isnull(actual.Status,'')<>'Annulled' then 0 when d.Status='Open' then 1 else 2 end,d.Id desc",c,(SqlTransaction)tx)){Add(prior,"@f",format);Add(prior,"@o",number);Add(prior,"@c",client);Add(prior,"@d",destination);await using var r=await prior.ExecuteReaderAsync();if(await r.ReadAsync()){var orderStatus=r.GetString(2);if(r.GetBoolean(3))throw new InvalidOperationException("La demanda no atendida de esta OC ya fue registrada.");if(!r.IsDBNull(1)&&orderStatus!="Annulled")activeOrder=r.GetInt32(1);else if(r.IsDBNull(1))openDraft=r.GetInt64(0);}}
                    if(activeOrder.HasValue)throw new InvalidOperationException($"La OC ya fue emitida como pedido {activeOrder.Value}.");if(openDraft.HasValue){await tx.CommitAsync();existing.Add(new{orderId=id,draftId=openDraft.Value});continue;}if(status!="Ready"&&status!="Changed")throw new InvalidOperationException("La OC todavía requiere revisión antes de generar el borrador.");
                    await using var q=new SqlCommand($@"declare @client int,@seller varchar(30),@address nvarchar(300);select top 1 @client=m.ClientId,@seller=m.SellerCode,@address=case when m.DeliveryAddress='' then coalesce(nullif(o.ExternalDestinationName,''),nullif(o.DeliveryAddress,''),o.ExternalDestinationCode) else m.DeliveryAddress end from RetailImportOrders o {LocationLookupSql("o","m")} join Clients c on c.Id=m.ClientId where o.Id=@id and m.Active=1 and {AllowedCodeSql("c","m.SellerCode")};if @client is null throw 51000,'Falta asociar cliente, local y código comercial.',1;if exists(select 1 from RetailImportLines where ImportOrderId=@id and (MatchStatus<>'Matched' or not exists(select 1 from RetailImportLineAllocations a where a.ImportLineId=RetailImportLines.Id))) throw 51000,'Existen productos pendientes de asociación o distribución.',1;insert RetailOrderDrafts(ImportOrderId,ClientId,SellerCode,DeliveryAddress,CreatedBy) output inserted.Id values(@id,@client,@seller,@address,@u);",c,(SqlTransaction)tx);Add(q,"@id",id);Add(q,"@u",UserId(h));var draft=Convert.ToInt64(await q.ExecuteScalarAsync());await using var u=new SqlCommand("update RetailImportOrders set Status='DraftCreated',DraftId=@d where Id=@id",c,(SqlTransaction)tx);Add(u,"@d",draft);Add(u,"@id",id);await u.ExecuteNonQueryAsync();await tx.CommitAsync();made.Add(new{orderId=id,draftId=draft});
                }catch{await tx.RollbackAsync();throw;}
            }catch(Exception ex){errors.Add(new{orderId=id,message=Clean(ex.Message)});}return Results.Ok(new{created=made,existing,errors});
        });

        group.MapGet("/drafts",async(HttpContext h)=>
        {
            await using var c=await Open(connectionString);await using var q=new SqlCommand(@"select d.Id,o.Retailer,o.ExternalOrderNumber,o.ExternalDestinationName,c.Name,d.SellerCode,d.CreatedAt,count(a.Id) from RetailOrderDrafts d join RetailImportOrders o on o.Id=d.ImportOrderId join Clients c on c.Id=d.ClientId join RetailImportLines l on l.ImportOrderId=o.Id join RetailImportLineAllocations a on a.ImportLineId=l.Id where d.Status='Open' and (@admin=1 or d.CreatedBy=@u) group by d.Id,o.Retailer,o.ExternalOrderNumber,o.ExternalDestinationName,c.Name,d.SellerCode,d.CreatedAt order by d.CreatedAt desc",c);Add(q,"@admin",h.User.IsInRole("Admin"));Add(q,"@u",UserId(h));await using var r=await q.ExecuteReaderAsync();var rows=new List<object>();while(await r.ReadAsync())rows.Add(new{id=r.GetInt64(0),retailer=r.GetString(1),orderNumber=r.GetString(2),destination=r.GetString(3),client=r.GetString(4),sellerCode=r.GetString(5),createdAt=r.GetDateTime(6),lines=r.GetInt32(7)});return Results.Ok(rows);
        });

        group.MapGet("/drafts/{id:long}",async(long id,HttpContext h)=>
            await LoadDraft(connectionString,id,h) is { } draft ? Results.Ok(draft) : Results.NotFound());


        return app;
    }

    static async Task<object> ImportFile(IFormFile file,int userId,string cs,int? forcedFormatId=null)
    {
        var ext=Path.GetExtension(file.FileName).ToLowerInvariant();if(ext is not(".xls" or ".xlsx"))throw new InvalidOperationException("Solo se permiten archivos .xls y .xlsx.");if(file.Length==0||file.Length>25*1024*1024)throw new InvalidOperationException("El archivo está vacío o supera 25 MB.");
        byte[] bytes;await using(var input=file.OpenReadStream()){using var mem=new MemoryStream();await input.CopyToAsync(mem);bytes=mem.ToArray();}var sheets=ReadWorkbook(new FormFile(new MemoryStream(bytes),0,bytes.Length,"file",file.FileName));
        await using var c=await Open(cs);var formats=await LoadFormats(c);var detected=Detect(sheets,formats,forcedFormatId);if(detected.Count==0)throw new InvalidOperationException(forcedFormatId.HasValue?"El formato seleccionado no contiene los campos mínimos para este archivo.":"No se reconoció un formato activo. Selecciona uno manualmente o configúralo en Parámetros > Retail.");
        var hash=Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();await using var tx=await c.BeginTransactionAsync(IsolationLevel.Serializable);long importId;DateTime createdAt;
        await using(var q=new SqlCommand("insert RetailImports(FileName,ContentType,FileHash,FileContent,Status,UploadedBy) output inserted.Id,inserted.CreatedAt values(@n,@ct,@h,@b,'Detected',@u)",c,(SqlTransaction)tx)){Add(q,"@n",Path.GetFileName(file.FileName));Add(q,"@ct",file.ContentType??"application/octet-stream");Add(q,"@h",hash);q.Parameters.Add("@b",SqlDbType.VarBinary,-1).Value=bytes;Add(q,"@u",userId);await using var inserted=await q.ExecuteReaderAsync();await inserted.ReadAsync();importId=inserted.GetInt64(0);createdAt=DateTime.SpecifyKind(inserted.GetDateTime(1),DateTimeKind.Utc);}
        var orderCount=0;var pending=0;var duplicate=0;var cumulativeDemand=new Dictionary<string,decimal>(StringComparer.OrdinalIgnoreCase);
        foreach(var block in detected)
        {
            foreach(var order in block.Orders)
            {
                foreach(var line in order.Lines)await MatchLine(c,(SqlTransaction)tx,block.Format,line);
                var fingerprint=Fingerprint(order);long? previous=null,existingDraft=null;string? previousFingerprint=null;string status=order.Lines.Any(x=>x.MatchStatus!="Matched")?"Blocked":"Ready";var lockKey=BusinessKey(block.Format.Id,order.Number,order.Client,order.DestinationCode);
                await AcquireOrderLock(c,(SqlTransaction)tx,lockKey);
                await using(var prior=new SqlCommand("select top 1 Id,Fingerprint from RetailImportOrders with(updlock,holdlock) where FormatId=@f and ExternalOrderNumber=@o and ExternalClient=@c and ExternalDestinationCode=@d order by Id desc",c,(SqlTransaction)tx)){Add(prior,"@f",block.Format.Id);Add(prior,"@o",order.Number);Add(prior,"@c",order.Client);Add(prior,"@d",order.DestinationCode);await using var r=await prior.ExecuteReaderAsync();if(await r.ReadAsync()){previous=r.GetInt64(0);previousFingerprint=r.GetString(1);}}
                await using(var generated=new SqlCommand(@"select top 1 d.Id,d.Status,d.ConvertedOrderId,isnull(actual.Status,''),source.Fingerprint from RetailImportOrders source join RetailOrderDrafts d on d.ImportOrderId=source.Id left join Orders actual on actual.Id=d.ConvertedOrderId where source.FormatId=@f and source.ExternalOrderNumber=@o and source.ExternalClient=@c and source.ExternalDestinationCode=@d and d.Status in('Open','Converted') order by case when d.Status='Converted' and isnull(actual.Status,'')<>'Annulled' then 0 when d.Status='Open' then 1 else 2 end,d.Id desc",c,(SqlTransaction)tx)){Add(generated,"@f",block.Format.Id);Add(generated,"@o",order.Number);Add(generated,"@c",order.Client);Add(generated,"@d",order.DestinationCode);await using var r=await generated.ExecuteReaderAsync();if(await r.ReadAsync()){var draftStatus=r.GetString(1);var orderStatus=r.GetString(3);if(draftStatus=="Converted"&&orderStatus!="Annulled")status="Duplicate";else if(draftStatus=="Open"){status="DraftCreated";existingDraft=r.GetInt64(0);}else status="Changed";}}
                if((status is "Ready" or "Blocked")&&previousFingerprint is not null&&previousFingerprint!=fingerprint)status="Changed";
                long orderId;await using(var q=new SqlCommand(@"insert RetailImportOrders(ImportId,FormatId,SheetName,Retailer,ExternalOrderNumber,ExternalClient,ExternalDestinationCode,ExternalDestinationName,DeliveryAddress,IssueDate,ReceptionStart,ReceptionEnd,Fingerprint,Status,PreviousOrderId,DraftId) output inserted.Id values(@i,@f,@s,@r,@o,@c,@dc,@dn,@a,@issued,@rs,@re,@fp,@status,@previous,@draft)",c,(SqlTransaction)tx)){Add(q,"@i",importId);Add(q,"@f",block.Format.Id);Add(q,"@s",order.Sheet);Add(q,"@r",block.Format.Retailer);Add(q,"@o",order.Number);Add(q,"@c",order.Client);Add(q,"@dc",order.DestinationCode);Add(q,"@dn",order.DestinationName);Add(q,"@a",order.Address);Add(q,"@issued",(object?)order.IssueDate??DBNull.Value);Add(q,"@rs",(object?)order.ReceptionStart??DBNull.Value);Add(q,"@re",(object?)order.ReceptionEnd??DBNull.Value);Add(q,"@fp",fingerprint);Add(q,"@status",status);Add(q,"@previous",(object?)previous??DBNull.Value);Add(q,"@draft",(object?)existingDraft??DBNull.Value);orderId=Convert.ToInt64(await q.ExecuteScalarAsync());}
                foreach(var line in order.Lines){decimal? stock=null,allocated=null;if(line.ProductCode is not null){await using var sq=new SqlCommand("select StockUnits from Products where Code=@p",c,(SqlTransaction)tx);Add(sq,"@p",line.ProductCode);var available=Convert.ToDecimal(await sq.ExecuteScalarAsync());cumulativeDemand.TryGetValue(line.ProductCode,out var reserved);stock=Math.Max(0,available-reserved);allocated=Math.Min(line.Quantity,stock.Value);cumulativeDemand[line.ProductCode]=reserved+allocated.Value;}var lineId=await InsertLine(c,(SqlTransaction)tx,orderId,line,stock);if(line.ProductCode is not null&&allocated.HasValue){await using var allocation=new SqlCommand("insert RetailImportLineAllocations(ImportLineId,ProductCode,QuantityUnits,StockSnapshotUnits,CreatedBy) values(@line,@product,@quantity,@stock,@user)",c,(SqlTransaction)tx);Add(allocation,"@line",lineId);Add(allocation,"@product",line.ProductCode);Add(allocation,"@quantity",allocated.Value);Add(allocation,"@stock",stock!.Value);Add(allocation,"@user",userId);await allocation.ExecuteNonQueryAsync();}}
                orderCount++;pending+=order.Lines.Count(x=>x.MatchStatus!="Matched");if(status=="Duplicate")duplicate++;
            }
        }
        var final=orderCount==0?"Failed":pending>0?"Blocked":"Detected";await using(var q=new SqlCommand("update RetailImports set Status=@s,SummaryJson=@j where Id=@id",c,(SqlTransaction)tx)){Add(q,"@s",final);Add(q,"@j",JsonSerializer.Serialize(new{orders=orderCount,pending,duplicates=duplicate}));Add(q,"@id",importId);await q.ExecuteNonQueryAsync();}await tx.CommitAsync();return new{importId,file=file.FileName,status=final,orders=orderCount,pending,duplicates=duplicate,fileBytes=bytes.Length,createdAt};
    }

    static async Task MatchLine(SqlConnection c,SqlTransaction? tx,Format format,Line line)
    {
        await using var q=new SqlCommand(@"select distinct ProductCode,case when ExternalCode<>'' and ExternalCode=@e then 'Equivalence' else 'EAN' end MatchMethod from RetailProductMappings where Active=1 and FormatId=@f and ((ExternalCode<>'' and ExternalCode=@e) or (Ean<>'' and Ean=@ean and (Presentation=@p or Presentation=''))) order by MatchMethod desc,ProductCode",c,tx);Add(q,"@f",format.Id);Add(q,"@e",line.ExternalCode);Add(q,"@ean",line.Ean);Add(q,"@p",line.Presentation);await using var r=await q.ExecuteReaderAsync();var found=new List<(string,string)>();while(await r.ReadAsync())found.Add((r.GetString(0),r.GetString(1)));await r.DisposeAsync();var distinct=found.Select(x=>x.Item1).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        if(IsPackPending(line.MatchMethod))
        {
            var packs=new HashSet<int>();
            foreach(var code in distinct)
            {
                await using var lookup=new SqlCommand("select Pack from Products where Code=@code",c,tx);
                Add(lookup,"@code",code);
                if(await lookup.ExecuteScalarAsync() is int pack&&pack>0)packs.Add(pack);else packs.Add(0);
            }
            if(packs.Count!=1||packs.Contains(0))
            {
                line.Observations="Conversión pendiente. Confirma un producto LC con unidades por caja válidas.";
                return;
            }
            var knownPack=packs.Single();
            line.Quantity=PackQuantity(line.Quantity,knownPack,line.MatchMethod);
            line.UnitPrice=PackPrice(line.UnitPrice,knownPack,line.MatchMethod);
            line.Pack=knownPack;
            line.MatchMethod=null;
        }
        if(distinct.Count==1){line.ProductCode=distinct[0];line.MatchMethod=found[0].Item2;line.MatchStatus="Matched";line.Observations="Equivalencia identificada automáticamente.";}else if(distinct.Count>1){line.MatchStatus="Pending";line.Observations=$"{distinct.Count} productos equivalentes disponibles. Distribuye la cantidad solicitada.";}else{line.MatchStatus="Pending";line.Observations="Sin equivalencia confirmada. Las sugerencias no se asignan automáticamente.";}
    }

    static async Task UpsertProductMapping(SqlConnection c,int formatId,string externalCode,string ean,string presentation,string productCode,int userId,SqlTransaction? tx=null,int? editingId=null)
    {
        externalCode=externalCode.Trim();ean=ean.Trim();presentation=presentation.Trim();productCode=productCode.Trim();if(string.IsNullOrWhiteSpace(productCode))throw new InvalidOperationException("El código interno es obligatorio.");if(string.IsNullOrWhiteSpace(externalCode)&&string.IsNullOrWhiteSpace(ean))throw new InvalidOperationException("Indica código externo o EAN.");
        await using var q=new SqlCommand(@"if not exists(select 1 from RetailImportFormats where Id=@f) throw 51000,'Formato no encontrado.',1;if not exists(select 1 from Products where Code=@p) throw 51000,'Producto interno no encontrado.',1;declare @target int;select top 1 @target=Id from RetailProductMappings where FormatId=@f and ProductCode=@p and ((@e<>'' and ExternalCode=@e) or (@e='' and ExternalCode='' and Ean=@ean and Presentation=@pr)) order by Active desc,UpdatedAt desc;if @editing is not null set @target=@editing;if @target is null insert RetailProductMappings(FormatId,ExternalCode,Ean,Presentation,ProductCode,ConfirmedBy) values(@f,@e,@ean,@pr,@p,@u);else update RetailProductMappings set FormatId=@f,ExternalCode=@e,Ean=@ean,Presentation=@pr,ProductCode=@p,Active=1,ConfirmedBy=@u,UpdatedAt=sysutcdatetime() where Id=@target",c,tx);Add(q,"@f",formatId);Add(q,"@e",externalCode);Add(q,"@ean",ean);Add(q,"@pr",presentation);Add(q,"@p",productCode);Add(q,"@u",userId);Add(q,"@editing",(object?)editingId??DBNull.Value);await q.ExecuteNonQueryAsync();
    }

    static byte[] BuildMappingTemplate(string format,string retailer)
    {
        static string X(string value)=>System.Security.SecurityElement.Escape(value)??"";using var output=new MemoryStream();using(var zip=new System.IO.Compression.ZipArchive(output,System.IO.Compression.ZipArchiveMode.Create,true)){void Entry(string path,string content){var e=zip.CreateEntry(path);using var w=new StreamWriter(e.Open(),new UTF8Encoding(false));w.Write(content);}Entry("[Content_Types].xml","<?xml version=\"1.0\" encoding=\"UTF-8\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/><Override PartName=\"/xl/worksheets/sheet1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/></Types>");Entry("_rels/.rels","<?xml version=\"1.0\" encoding=\"UTF-8\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>");Entry("xl/workbook.xml","<?xml version=\"1.0\" encoding=\"UTF-8\"?><workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><sheets><sheet name=\"Equivalencias\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>");Entry("xl/_rels/workbook.xml.rels","<?xml version=\"1.0\" encoding=\"UTF-8\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet1.xml\"/></Relationships>");string Row(params string[] cells)=>"<row>"+string.Concat(cells.Select(v=>$"<c t=\"inlineStr\"><is><t>{X(v)}</t></is></c>"))+"</row>";Entry("xl/worksheets/sheet1.xml","<?xml version=\"1.0\" encoding=\"UTF-8\"?><worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><sheetData>"+Row("Código interno","Código externo","EAN","Presentación","Cadena","Formato")+Row("","","","",retailer,format)+"</sheetData></worksheet>");}return output.ToArray();
    }
    static string SafeFileName(string value)=>string.Concat(value.Select(c=>Path.GetInvalidFileNameChars().Contains(c)?'_':c));

    static async Task<long> InsertLine(SqlConnection c,SqlTransaction tx,long orderId,Line x,decimal? stock){await using var q=new SqlCommand(@"insert RetailImportLines(ImportOrderId,RowNumber,ExternalCode,Ean,Description,Quantity,UnitOfMeasure,Presentation,Pack,UnitPrice,PriceIncludesTax,ProductCode,MatchMethod,MatchStatus,Observations,StockAvailableUnits) output inserted.Id values(@o,@row,@e,@ean,@d,@q,@u,@p,@pack,@price,@tax,@product,@method,@status,@obs,@stock)",c,tx);Add(q,"@o",orderId);Add(q,"@row",x.Row);Add(q,"@e",x.ExternalCode);Add(q,"@ean",x.Ean);Add(q,"@d",x.Description);Add(q,"@q",x.Quantity);Add(q,"@u",x.Uom);Add(q,"@p",x.Presentation);Add(q,"@pack",(object?)x.Pack??DBNull.Value);Add(q,"@price",(object?)x.UnitPrice??DBNull.Value);Add(q,"@tax",x.PriceIncludesTax);Add(q,"@product",(object?)x.ProductCode??DBNull.Value);Add(q,"@method",(object?)x.MatchMethod??DBNull.Value);Add(q,"@status",x.MatchStatus);Add(q,"@obs",x.Observations);Add(q,"@stock",(object?)stock??DBNull.Value);return Convert.ToInt64(await q.ExecuteScalarAsync());}

    static List<Detected> Detect(List<Sheet> sheets,List<Format> formats,int? forcedFormatId=null)
    {
        var result=new List<Detected>();var allowed=forcedFormatId.HasValue?formats.Where(x=>x.Id==forcedFormatId.Value).ToList():formats;
        foreach(var sheet in sheets)
        {
            var ranked=AssessFormats(new(){sheet},allowed).OrderByDescending(x=>x.Score).ToList();
            foreach(var assessed in ranked)
            {
                if(!forcedFormatId.HasValue&&assessed.Score<=0)continue;var format=assessed.Format;var orders=format.FixedColumns.Count>0?ParseFixed(sheet,format):ParseHeaderMapped(sheet,format);
                if(orders.Count>0){result.Add(new Detected(format,orders));break;}
            }
        }
        return result;
    }

    static List<Order> ParseHeaderMapped(Sheet sheet,Format format)
    {
        for(var row=0;row<Math.Min(sheet.Rows.Count,format.ScanHeaderRows);row++)
        {
            var map=HeaderMap(sheet.Rows[row],format.Aliases);if(!map.ContainsKey("orderNumber")||!map.ContainsKey("quantity")||(!map.ContainsKey("externalCode")&&!map.ContainsKey("ean")))continue;var orders=new Dictionary<string,Order>();
            for(var i=row+1;i<sheet.Rows.Count;i++){var cells=sheet.Rows[i];var repeated=HeaderMap(cells,format.Aliases);if(repeated.ContainsKey("orderNumber")&&repeated.ContainsKey("quantity")){map=repeated;continue;}var number=Cell(cells,map,"orderNumber");var qty=Decimal(Cell(cells,map,"quantity"));if(string.IsNullOrWhiteSpace(number)||qty is null||qty<=0)continue;AddParsedLine(orders,sheet.Name,format,i,cells,map,number,qty.Value);}
            if(orders.Count>0)return orders.Values.ToList();
        }
        return new();
    }

    static List<Order> ParseFixed(Sheet sheet,Format format)
    {
        var headerRow=Enumerable.Range(0,Math.Min(sheet.Rows.Count,format.ScanHeaderRows)).OrderByDescending(i=>PatternScore(sheet.Rows[i],format.Patterns)).FirstOrDefault();if(PatternScore(sheet.Rows[headerRow],format.Patterns)==0)return new();
        var map=format.FixedColumns.ToDictionary(x=>x.Key,x=>Math.Max(0,x.Value-1),StringComparer.OrdinalIgnoreCase);var orders=new Dictionary<string,Order>();var current=Value(sheet.Rows[headerRow],format.OrderNumberHeaderColumn-1);current=ExtractOrder(current,format.OrderNumberRegex);
        for(var i=headerRow+1;i<sheet.Rows.Count;i++)
        {
            var cells=sheet.Rows[i];var marker=Value(cells,format.OrderMarkerColumn-1);var changed=ExtractOrder(marker,format.OrderMarkerRegex);if(!string.IsNullOrWhiteSpace(changed)){current=changed;continue;}
            if(PatternScore(cells,format.Patterns)>=Math.Max(2,format.Patterns.Length-1)){var fromHeader=ExtractOrder(Value(cells,format.OrderNumberHeaderColumn-1),format.OrderNumberRegex);if(!string.IsNullOrWhiteSpace(fromHeader))current=fromHeader;continue;}
            var number=map.TryGetValue("orderNumber",out var on)?Value(cells,on):current;number=ExtractOrder(number,format.OrderNumberRegex);var qty=Decimal(map.TryGetValue("quantity",out var qi)?Value(cells,qi):"");if(string.IsNullOrWhiteSpace(number)||qty is null||qty<=0)continue;AddParsedLine(orders,sheet.Name,format,i,cells,map,number,qty.Value);
        }
        return orders.Values.ToList();
    }

    static void AddParsedLine(Dictionary<string,Order> orders,string sheet,Format format,int row,List<string> cells,Dictionary<string,int> map,string number,decimal quantity)
    {
        var client=Cell(cells,map,"client");if(string.IsNullOrWhiteSpace(client))client=format.Retailer;var dc=Cell(cells,map,"destinationCode");var dn=Cell(cells,map,"destinationName");var key=$"{number}|{client}|{dc}|{dn}";if(!orders.TryGetValue(key,out var order)){order=new Order{Number=number,Client=client,DestinationCode=dc,DestinationName=dn,Address=Cell(cells,map,"deliveryAddress"),Sheet=sheet,IssueDate=Date(Cell(cells,map,"issueDate")),ReceptionStart=Date(Cell(cells,map,"receptionStart")),ReceptionEnd=Date(Cell(cells,map,"receptionEnd"))};orders[key]=order;}var pack=Decimal(Cell(cells,map,"presentation"));var unit=Cell(cells,map,"uom");
        var cases=format.QuantityIsCases;
        if(format.QuantityFromUom)
        {
            cases=Normalize(unit) switch {
                "CAJA" or "CAJAS" or "CAJ" or "CJ" or "CASE" or "CASES" => true,
                "UND" or "UN" or "UNIDAD" or "UNIDADES" or "UNIT" or "UNITS" or "EA" or "EACH" => false,
                _ => throw new RetailSampleException($"Fila {row+1}: revisa la unidad de medida. Usa unidades o cajas.")
            };
        }
        var price=Decimal(Cell(cells,map,"price"));
        var sourceQuantity=quantity;
        var pending=format.RequireNumericPack&&(cases||format.PricePerPack&&price.HasValue)&&!(pack>0);
        if(cases&&pack>0)quantity*=pack.Value;
        if(format.PricePerPack&&price.HasValue&&pack>0)price/=pack.Value;
        if(!format.PriceIncludesTax&&price.HasValue)price*=1+format.TaxRate;
        order.Lines.Add(new Line{Row=row+1,ExternalCode=Cell(cells,map,"externalCode"),Ean=Cell(cells,map,"ean"),Description=Cell(cells,map,"description"),
            Quantity=quantity,SourceQuantity=sourceQuantity,SourceUom=cases?"Cajas":"Unidades",Uom=unit,Presentation=Cell(cells,map,"presentation"),Pack=pack,UnitPrice=price,PriceIncludesTax=true,
            MatchMethod=pending?(cases?(format.PricePerPack&&price.HasValue?"PackPendingBoth":"PackPendingCases"):"PackPendingPrice"):null});
    }
    static bool IsPackPending(string? method)=>method is "PackPendingCases" or "PackPendingPrice" or "PackPendingBoth";
    static decimal PackQuantity(decimal quantity,int pack,string? method)=>method is "PackPendingCases" or "PackPendingBoth"?quantity*pack:quantity;
    static decimal? PackPrice(decimal? price,int pack,string? method)=>method is "PackPendingPrice" or "PackPendingBoth"?price/pack:price;
    static Dictionary<string,int> HeaderMap(List<string> cells,Dictionary<string,string[]> aliases){var map=new Dictionary<string,int>();for(var i=0;i<cells.Count;i++){var value=Normalize(cells[i]);foreach(var a in aliases)if(a.Value.Any(v=>Normalize(v)==value)){map[a.Key]=i;break;}}return map;}
    static string Cell(List<string> row,Dictionary<string,int> map,string field)=>map.TryGetValue(field,out var i)&&i<row.Count?row[i].Trim():"";
    static string Value(List<string> row,int index)=>index>=0&&index<row.Count?row[index].Trim():"";
    static string ExtractOrder(string value,string pattern){if(string.IsNullOrWhiteSpace(value))return "";if(string.IsNullOrWhiteSpace(pattern))return value.Trim();var match=Regex.Match(value,pattern,RegexOptions.IgnoreCase);return match.Success?(match.Groups.Count>1?match.Groups[1].Value:match.Value).Trim():"";}
    static int PatternScore(List<string> row,string[] patterns){var normalized=row.Select(Normalize).ToArray();return patterns.Count(pattern=>normalized.Any(cell=>cell.Contains(Normalize(pattern),StringComparison.OrdinalIgnoreCase)));}
    static List<Assessment> AssessFormats(List<Sheet> sheets,List<Format> formats){var result=new List<Assessment>();foreach(var format in formats){var score=sheets.SelectMany(s=>s.Rows.Take(format.ScanHeaderRows)).Select(r=>PatternScore(r,format.Patterns)).DefaultIfEmpty(0).Max();var missing=new List<string>();if(format.FixedColumns.Count==0){foreach(var required in new[]{"orderNumber","quantity"})if(!format.Aliases.ContainsKey(required))missing.Add(required);if(!format.Aliases.ContainsKey("externalCode")&&!format.Aliases.ContainsKey("ean"))missing.Add("externalCode/EAN");}else{foreach(var required in new[]{"quantity"})if(!format.FixedColumns.ContainsKey(required))missing.Add(required);if(!format.FixedColumns.ContainsKey("externalCode")&&!format.FixedColumns.ContainsKey("ean"))missing.Add("externalCode/EAN");if(!format.FixedColumns.ContainsKey("orderNumber")&&format.OrderNumberHeaderColumn<=0)missing.Add("orderNumber");}result.Add(new Assessment(format,score,missing));}return result;}
    static List<Sheet> ReadWorkbook(IFormFile file){using var stream=file.OpenReadStream();using var reader=ExcelReaderFactory.CreateReader(stream);var sheets=new List<Sheet>();do{var rows=new List<List<string>>();while(reader.Read()){var cells=new List<string>();for(var i=0;i<reader.FieldCount;i++)cells.Add(Convert.ToString(reader.GetValue(i),CultureInfo.InvariantCulture)?.Trim()??"");rows.Add(cells);}sheets.Add(new Sheet(reader.Name,rows));}while(reader.NextResult());return sheets;}
    static async Task<List<Format>> LoadFormats(SqlConnection c){await using var q=new SqlCommand("select Id,Name,Retailer,DetectionPatternsJson,HeaderAliasesJson,ReadingRulesJson,PriceIncludesTax from RetailImportFormats where Active=1",c);await using var r=await q.ExecuteReaderAsync();var rows=new List<Format>();while(await r.ReadAsync()){rows.Add(ReadFormat(r.GetInt32(0),r.GetString(1),r.GetString(2),r.GetString(3),r.GetString(4),r.GetString(5),r.GetBoolean(6)));}return rows;}
    static Format ReadFormat(int id,string name,string retailer,string patternsJson,string aliasesJson,string rulesJson,bool includesTax){var patterns=JsonSerializer.Deserialize<string[]>(patternsJson,Json)??[];var aliases=JsonSerializer.Deserialize<Dictionary<string,string[]>>(aliasesJson,Json)??new();var rules=JsonDocument.Parse(rulesJson).RootElement.Clone();var fixedColumns=rules.TryGetProperty("fixedColumns",out var fc)?JsonSerializer.Deserialize<Dictionary<string,int>>(fc.GetRawText(),Json)??new():new();int Int(string key,int fallback=0)=>rules.TryGetProperty(key,out var v)&&v.TryGetInt32(out var n)?n:fallback;string Text(string key,string fallback="")=>rules.TryGetProperty(key,out var v)?v.GetString()??fallback:fallback;bool Bool(string key)=>rules.TryGetProperty(key,out var v)&&v.ValueKind==JsonValueKind.True;decimal Number(string key,decimal fallback)=>rules.TryGetProperty(key,out var v)&&v.TryGetDecimal(out var n)?n:fallback;return new Format(id,name,retailer,patterns,aliases,fixedColumns,includesTax,Bool("quantityIsCases"),Bool("quantityFromUom"),Bool("requireNumericPack"),Bool("pricePerPack"),Number("taxRate",.18m),Int("scanHeaderRows",80),Int("orderNumberHeaderColumn"),Int("orderMarkerColumn"),Text("orderNumberRegex","(\\d{5,})"),Text("orderMarkerRegex","(?:O/?C)\\s*(\\d{5,})"));}
    static string BusinessKey(int formatId,string order,string client,string destination)=>$"retail:{formatId}:{Normalize(order)}:{Normalize(client)}:{Normalize(destination)}";
    static async Task AcquireOrderLock(SqlConnection c,SqlTransaction tx,string resource){await using var q=new SqlCommand("declare @result int;exec @result=sys.sp_getapplock @Resource=@resource,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=15000;if @result<0 throw 51000,'Otra importación está procesando la misma OC. Intenta nuevamente.',1",c,tx);Add(q,"@resource",resource);await q.ExecuteNonQueryAsync();}
    static string Fingerprint(Order o){var raw=string.Join("|",o.Lines.OrderBy(x=>x.Row).Select(x=>$"{x.ExternalCode}:{x.Ean}:{x.Quantity}:{x.UnitPrice}"));return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(raw))).ToLowerInvariant();}
    static JsonElement Parse(string json)=>JsonDocument.Parse(json).RootElement.Clone();static string RawOr(JsonElement e,string fallback)=>e.ValueKind is JsonValueKind.Undefined or JsonValueKind.Null?fallback:e.GetRawText();
    static decimal? Decimal(string x)=>decimal.TryParse(x,NumberStyles.Any,CultureInfo.InvariantCulture,out var a)?a:decimal.TryParse(x,NumberStyles.Any,new CultureInfo("es-PE"),out a)?a:null;
    static DateTime? Date(string x){if(DateTime.TryParse(x,CultureInfo.InvariantCulture,DateTimeStyles.None,out var d))return d;if(double.TryParse(x,NumberStyles.Any,CultureInfo.InvariantCulture,out var n)&&n>1)return DateTime.FromOADate(n);return null;}
    static string Normalize(string s){var d=(s??"").Normalize(NormalizationForm.FormD);return new string(d.Where(c=>CharUnicodeInfo.GetUnicodeCategory(c)!=UnicodeCategory.NonSpacingMark).Select(c=>char.IsLetterOrDigit(c)?char.ToUpperInvariant(c):' ').ToArray()).Replace("  "," ").Trim();}
    static string PortfolioCodeSql(string client,string code)=>$"""
        exists(select 1 from dbo.fn_CommercialPortfolio(convert(date,dateadd(hour,-5,sysutcdatetime()))) portfolio
            join Users owner on owner.Id=portfolio.SellerUserId and owner.Active=1 and owner.Role='Seller'
            join UserSellerCodes assignment on assignment.UserId=owner.Id
            join Sellers eligible on eligible.Code=assignment.SellerCode and eligible.Active=1
            where portfolio.ClientId={client}.Id and {code}=eligible.Code)
        """;

    static string AssignedCodeSql(string client,string code)=>$"""
        ({PortfolioCodeSql(client,code)} or
            (not {PortfolioCodeSql(client,"eligible.Code")} and exists(
                select 1 from Sellers direct where direct.Code={client}.SellerCode and direct.Active=1 and direct.Code={code})))
        """;

    internal static async Task<RetailDraft?> LoadDraft(string connectionString,long id,HttpContext h)
    {
            await using var c=await Open(connectionString);await using var q=new SqlCommand(@"select d.Id,d.ClientId,c.Code,c.Name,c.Ruc,c.FiscalAddress,d.DeliveryAddress,c.PaymentTerms,d.SellerCode,o.ExternalOrderNumber,o.Retailer,l.Id,a.ProductCode,p.Description,p.Size,p.Pack,l.Quantity,a.QuantityUnits,coalesce(l.UnitPrice,p.UnitPrice),p.StockUnits,l.RowNumber from RetailOrderDrafts d join RetailImportOrders o on o.Id=d.ImportOrderId join Clients c on c.Id=d.ClientId join RetailImportLines l on l.ImportOrderId=o.Id join RetailImportLineAllocations a on a.ImportLineId=l.Id join Products p on p.Code=a.ProductCode where d.Id=@id and d.Status='Open' and (@admin=1 or d.CreatedBy=@u) order by l.RowNumber,a.Id",c);Add(q,"@id",id);Add(q,"@admin",h.User.IsInRole("Admin"));Add(q,"@u",UserId(h));await using var r=await q.ExecuteReaderAsync();RetailDraftHeader? header=null;var source=new List<DraftLineRow>();while(await r.ReadAsync()){header??=new(r.GetInt64(0),new(r.GetInt32(1),r.GetString(2),r.GetString(3),r.GetString(4),r.GetString(5),r.GetString(6),r.GetString(7)),r.GetString(8),r.GetString(9),r.GetString(10));source.Add(new(r.GetInt64(11),r.GetString(12),r.GetString(13),r.GetString(14),Math.Max(1,r.GetInt32(15)),r.GetDecimal(16),r.GetDecimal(17),r.GetDecimal(18),r.GetDecimal(19),r.GetInt32(20)));}if(header is null)return null;var expanded=new List<(DraftLineRow Row,decimal Requested)>();foreach(var groupRows in source.GroupBy(x=>x.SourceLineId)){var requested=groupRows.First().SourceRequested;var assigned=groupRows.Sum(x=>x.Allocated);var shortage=Math.Max(0,requested-assigned);var rows=groupRows.ToList();for(var index=0;index<rows.Count;index++)expanded.Add((rows[index],rows[index].Allocated+(index==rows.Count-1?shortage:0)));}var lines=expanded.GroupBy(x=>x.Row.ProductCode,StringComparer.OrdinalIgnoreCase).Select(g=>{var first=g.First().Row;var allocated=g.Sum(x=>x.Row.Allocated);var requested=g.Sum(x=>x.Requested);var price=allocated>0?g.Sum(x=>x.Row.Price*x.Row.Allocated)/allocated:first.Price;return new RetailDraftLine(first.ProductCode,first.Description,first.Size,first.Pack,(int)(allocated/first.Pack),(int)(allocated%first.Pack),price,first.Stock,requested);}).ToList();return new(header,lines);
    }

    internal static async Task RecordIssue(string connectionString,long id,HttpContext h,string state,string message)
    {
        await using var c=await Open(connectionString);
        await using var q=new SqlCommand("update RetailOrderDrafts set IssueState=@state,IssueMessage=@message where Id=@id and Status='Open' and (@admin=1 or CreatedBy=@u)",c);
        Add(q,"@state",state);Add(q,"@message",message.Length>500?message[..500]:message);
        Add(q,"@id",id);Add(q,"@admin",h.User.IsInRole("Admin"));Add(q,"@u",UserId(h));
        await q.ExecuteNonQueryAsync();
    }

    // Legacy evidence is read-only. Never create a link from a timestamp match.
    const string DemandEvidenceSql="""
        select u.Id,u.ProductCode,u.ProductDescription,u.RequestedQuantity,u.IssuedQuantity,u.UnmetQuantity,u.AvailableStock
        from UnmetDemand u
        where u.Status='Active' and (u.RetailDraftId=draft.Id or (
            draft.StockConfirmedAt is null and u.RetailDraftId is null and u.OrderId is null
            and u.ClientId=draft.ClientId and u.SellerId=draft.CreatedBy and u.SellerCode=draft.SellerCode
            and u.CreatedAt=convert(datetime2(0),draft.ConvertedAt) and u.IssuedQuantity=0 and u.AvailableStock=0
            and exists(select 1 from RetailImportLines candidate
                join RetailImportLineAllocations allocation on allocation.ImportLineId=candidate.Id
                where candidate.ImportOrderId=draft.ImportOrderId and allocation.ProductCode=u.ProductCode)
            and not exists(select 1 from RetailOrderDrafts other where other.Id<>draft.Id
                and other.CompletedWithoutOrder=1 and other.ClientId=draft.ClientId and other.CreatedBy=draft.CreatedBy
                and other.SellerCode=draft.SellerCode and convert(datetime2(0),other.ConvertedAt)=u.CreatedAt)))
        """;

    static string TrackingSql(string user)=>$"""
        outer apply (
            select top(1) d.*
            from RetailImportOrders source
            join RetailOrderDrafts d on d.ImportOrderId=source.Id
            left join Orders linked on linked.Id=d.ConvertedOrderId
            where (source.Id=o.Id or d.Id=o.DraftId or
                (source.FormatId=o.FormatId and source.ExternalOrderNumber=o.ExternalOrderNumber
                 and source.ExternalClient=o.ExternalClient and source.ExternalDestinationCode=o.ExternalDestinationCode))
              and (d.Status='Open' or d.CompletedWithoutOrder=1
                   or (linked.Id is not null and (linked.Status<>'Annulled' or source.Id=o.Id)))
            order by case when linked.Status<>'Annulled' then 0 when d.CompletedWithoutOrder=1 then 1
                          when d.Status='Open' then 2 else 3 end,
                     case when source.Id=o.Id then 0 else 1 end,d.Id desc
        ) draft
        left join Orders actual on actual.Id=draft.ConvertedOrderId
        {LocationLookupSql("o","m")}
        outer apply (
            select count(*) Total,count(case when l.MatchStatus='Matched' then 1 end) Matched,
                count(case when l.MatchStatus<>'Matched' or assigned.Found is null then 1 end) Pending,
                sum(l.Quantity*l.UnitPrice) Amount,sum(l.Quantity) Requested
            from RetailImportLines l
            outer apply (select top (1) 1 Found from RetailImportLineAllocations a where a.ImportLineId=l.Id) assigned
            where l.ImportOrderId=o.Id
        ) lines
        cross apply (select convert(bit,case when m.Active=1 and exists(select 1 from Clients c
            where c.Id=m.ClientId and {AllowedCodeSql("c","m.SellerCode")}) then 1 else 0 end) LocationMapped) setup
        cross apply (select convert(bit,case when @admin=1 or
            (draft.CreatedBy={user} and (actual.Id is null or actual.SellerId={user})) then 1 else 0 end) Accessible) tracked
        outer apply (select sum(e.UnmetQuantity) Total from ({DemandEvidenceSql}) e
            where draft.CompletedWithoutOrder=1) evidence
        cross apply (select case
            when actual.Id is not null then 'Issued'
            when draft.CompletedWithoutOrder=1 and evidence.Total>0 and draft.StockConfirmedAt is not null then 'Demand'
            when draft.CompletedWithoutOrder=1 and evidence.Total=(select sum(l.Quantity) from RetailImportLines l
                where l.ImportOrderId=draft.ImportOrderId) and evidence.Total>0 then 'DemandLegacy'
            when draft.CompletedWithoutOrder=1 then 'Audit'
            when draft.Status='Open' and tracked.Accessible=0 then 'Review'
            when draft.Status='Open' and draft.IssueState='Stock' then 'Review'
            when draft.Status='Open' and draft.IssueState='Error' then 'Retry'
            when draft.Status='Open' then 'Ready'
            when o.Status='Duplicate' and draft.Id is null then 'Audit'
            when o.Status='Ready' and setup.LocationMapped=1 and lines.Pending=0 and lines.Total>0 then 'Prepare'
            else 'Review' end State) outcome
        """;

    static string AllowedCodeSql(string client,string code)=>$"""
        (exists(select 1 from Sellers valid where valid.Active=1 and valid.Code={code}) and (
            {AssignedCodeSql(client,code)} or
            (not {PortfolioCodeSql(client,"eligible.Code")} and not exists(
                select 1 from Sellers direct where direct.Active=1 and direct.Code={client}.SellerCode))))
        """;

    static string LocationLookupSql(string order,string alias)=>$"""
        outer apply (
          select top (1) mapping.Id,mapping.ClientId,mapping.SellerCode,mapping.DeliveryAddress,mapping.Active
          from RetailLocationMappings mapping join RetailImportFormats format on format.Id=mapping.FormatId
          where format.Retailer={order}.Retailer and (
             ({order}.ExternalDestinationCode<>'' and mapping.ExternalDestinationCode={order}.ExternalDestinationCode)
             or ({order}.ExternalDestinationCode='' and mapping.ExternalDestinationCode='' and
                 mapping.ExternalClient={order}.ExternalClient and mapping.ExternalDestinationName={order}.ExternalDestinationName))
          order by mapping.Active desc,
            case when mapping.FormatId={order}.FormatId and mapping.ExternalClient={order}.ExternalClient
              and mapping.ExternalDestinationName={order}.ExternalDestinationName then 0 else 1 end,
            mapping.UpdatedAt desc,mapping.Id desc
        ) {alias}
        """;

    static async Task<IResult> SaveLocation(string connectionString,int? id,LocationEditInput input,HttpContext context)
    {
        if(!context.User.IsInRole("Admin"))return Results.Forbid();
        var client=input.ExternalClient.Trim();
        var code=input.DestinationCode.Trim();
        var destination=input.Destination.Trim();
        var address=input.DeliveryAddress.Trim();
        var seller=input.SellerCode.Trim();
        if(client.Length is 0 or >160 || code.Length>100 || destination.Length>200 || address.Length>300 || seller.Length is 0 or >30)
            return Results.BadRequest(new{message="Revisa el cliente externo, el destino, la dirección y el código comercial."});
        await using var connection=await Open(connectionString);
        await using var command=new SqlCommand("""
            if not exists(select 1 from RetailImportFormats where Id=@format)
                or not exists(select 1 from Clients where Id=@client)
                or not exists(select 1 from Sellers where Code=@seller)
                throw 51000,'Selecciona un formato, un cliente interno y un código comercial existentes.',1;
            if @id is null
                insert RetailLocationMappings(FormatId,ExternalClient,ExternalDestinationCode,ExternalDestinationName,ClientId,DeliveryAddress,SellerCode,UpdatedBy)
                values(@format,@external,@code,@destination,@client,@address,@seller,@user);
            else
                update RetailLocationMappings set FormatId=@format,ExternalClient=@external,ExternalDestinationCode=@code,
                    ExternalDestinationName=@destination,ClientId=@client,DeliveryAddress=@address,SellerCode=@seller,Active=@active,
                    UpdatedAt=sysutcdatetime(),UpdatedBy=@user where Id=@id;
            """,connection);
        Add(command,"@id",(object?)id??DBNull.Value);Add(command,"@format",input.FormatId);Add(command,"@external",client);
        Add(command,"@code",code);Add(command,"@destination",destination);Add(command,"@client",input.ClientId);
        Add(command,"@address",address);Add(command,"@seller",seller);Add(command,"@active",input.Active);Add(command,"@user",UserId(context));
        try{return await command.ExecuteNonQueryAsync()==0?Results.NotFound():Results.NoContent();}
        catch(SqlException ex) when(ex.Number is 2601 or 2627){return Results.Conflict(new{message="Este destino ya tiene una asociación. Edita el registro existente."});}
        catch(SqlException ex) when(ex.Number==51000){return Results.BadRequest(new{message=Clean(ex.Message)});}
    }

    static int UserId(HttpContext h)=>int.Parse(h.User.FindFirst("uid")!.Value);static async Task<SqlConnection> Open(string cs){var c=new SqlConnection(cs);await c.OpenAsync();return c;}static void Add(SqlCommand q,string n,object value)=>q.Parameters.AddWithValue(n,value);static string Clean(string x)=>x.Split('\n')[0].Replace("Microsoft.Data.SqlClient.SqlException","").Trim();
    sealed class RetailSampleException(string message) : Exception(message) { }
    record Sheet(string Name,List<List<string>> Rows);record Format(int Id,string Name,string Retailer,string[] Patterns,Dictionary<string,string[]> Aliases,Dictionary<string,int> FixedColumns,bool PriceIncludesTax,bool QuantityIsCases,bool QuantityFromUom,bool RequireNumericPack,bool PricePerPack,decimal TaxRate,int ScanHeaderRows,int OrderNumberHeaderColumn,int OrderMarkerColumn,string OrderNumberRegex,string OrderMarkerRegex);record Assessment(Format Format,int Score,List<string> Missing);record Detected(Format Format,List<Order> Orders);
    sealed class Order{public string Number="",Client="",DestinationCode="",DestinationName="",Address="",Sheet="";public DateTime? IssueDate,ReceptionStart,ReceptionEnd;public List<Line> Lines=new();}
    sealed class Line{public int Row;public string ExternalCode="",Ean="",Description="",Uom="",Presentation="",MatchStatus="Pending",Observations="";public decimal Quantity,SourceQuantity;public string SourceUom="";public decimal? Pack,UnitPrice;public bool PriceIncludesTax;public string? ProductCode,MatchMethod;}
}
public record FormatInput(string Name,string Retailer,JsonElement DetectionPatterns,JsonElement HeaderAliases,JsonElement ReadingRules,bool PriceIncludesTax,bool Active);
public record ProductMappingInput(string ProductCode);
public record ProductMappingEditInput(int FormatId,string ExternalCode,string Ean,string Presentation,string ProductCode);
public record LineAllocationsInput(List<LineAllocationInput> Items);
public record LineAllocationInput(string ProductCode,decimal Boxes,decimal Units);
public record LocationMappingInput(int ClientId,string DeliveryAddress,string SellerCode);
public record LocationEditInput(int FormatId,string ExternalClient,string DestinationCode,string Destination,int ClientId,string DeliveryAddress,string SellerCode,bool Active);
public record CreateDraftsInput(long[] OrderIds);
internal record RetailDraftClient(int Id,string Code,string Name,string Ruc,string FiscalAddress,string DeliveryAddress,string PaymentTerms);
internal record RetailDraftHeader(long Id,RetailDraftClient Client,string SellerCode,string ExternalOrderNumber,string Retailer);
internal record RetailDraftLine(string Code,string Description,string Size,int Pack,int Boxes,int Units,decimal Price,decimal StockUnits,decimal RequestedUnits);
internal record RetailDraft(RetailDraftHeader Header,List<RetailDraftLine> Lines);
internal record DraftLineRow(long SourceLineId,string ProductCode,string Description,string Size,int Pack,decimal SourceRequested,decimal Allocated,decimal Price,decimal Stock,int RowNumber);
