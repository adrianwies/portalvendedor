using System.Data;
using System.Globalization;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using ExcelDataReader;
using Microsoft.Data.SqlClient;

public static class CommercialHistoricalImports
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private static readonly string[] Required = ["ID_MOVIMIENTO","FECHA","DOCUMENTO","CODIGO_CLIENTE","CODIGO_VENDEDOR","CODIGO_PRODUCTO","LINEA","VN","SOLES"];
    private const string Evaluate = """
        select r.Line,r.MovementKey,r.PayloadHash,r.Amount,r.DataJson,
           coalesce(r.AppliedState,case when r.Observation is not null then 'Observado'
                when cl.Id is null or seller.Code is null then 'Observado'
                when requested.SourceDataset is not null and (legacy.SourceDataset is null or
                     (linked.MovementKey is not null and linked.MovementKey<>r.MovementKey) or
                     (ByMovement.SourceDataset is not null and
                        (ByMovement.SourceDataset<>requested.SourceDataset or ByMovement.SourceRow<>requested.SourceRow)))
                     then 'Observado'
                when currentVersion.PayloadHash=r.PayloadHash then 'Duplicado'
                when currentVersion.SourceDataset is not null then 'Corrección'
                when legacy.SourceDataset is not null then 'Corrección'
                when exists(select 1 from dbo.HistoricalSalesLines h
                     left join dbo.CommercialHistoricalMovementVersions v on v.SourceDataset=h.SourceDataset and v.SourceRow=h.SourceRow
                     where v.SourceDataset is null and h.SourceYear=year(r.SaleDate) and h.SourceMonth=month(r.SaleDate))
                     then 'Observado'
                else 'Válido' end) State,
           coalesce(r.Observation,case when cl.Id is null or seller.Code is null then N'Código de cliente o vendedor sin registrar.' end,
                case when requested.SourceDataset is not null and (legacy.SourceDataset is null or
                     (linked.MovementKey is not null and linked.MovementKey<>r.MovementKey) or
                     (ByMovement.SourceDataset is not null and
                        (ByMovement.SourceDataset<>requested.SourceDataset or ByMovement.SourceRow<>requested.SourceRow)))
                     then N'La referencia histórica no coincide con la línea original o ya pertenece a otro movimiento.' end,
                case when currentVersion.SourceDataset is null and legacy.SourceDataset is null and exists(
                     select 1 from dbo.HistoricalSalesLines h
                     left join dbo.CommercialHistoricalMovementVersions v on v.SourceDataset=h.SourceDataset and v.SourceRow=h.SourceRow
                     where v.SourceDataset is null and h.SourceYear=year(r.SaleDate) and h.SourceMonth=month(r.SaleDate))
                     then N'Mes con histórico anterior sin identificadores compatibles. Conciliar antes de agregar líneas.' end) Observation,
           currentVersion.SourceDataset CurrentDataset,legacy.SourceDataset LegacyDataset,legacy.SourceRow LegacyRow
        from dbo.CommercialHistoricalImportRows r
        left join dbo.CommercialHistoricalMovementVersions currentVersion on currentVersion.MovementKey=r.MovementKey and currentVersion.Active=1
        left join dbo.Clients cl on cl.Code=json_value(r.DataJson,'$.client')
        left join dbo.Sellers seller on seller.Code=json_value(r.DataJson,'$.seller')
        outer apply (select json_value(r.DataJson,'$.legacyDataset') SourceDataset,try_convert(int,json_value(r.DataJson,'$.legacyRow')) SourceRow) requested
        left join dbo.HistoricalSalesLines legacy on legacy.SourceDataset=requested.SourceDataset and legacy.SourceRow=requested.SourceRow
          and legacy.SourceDataset not like 'AIRY[_]%'
          and legacy.InvoiceNumber=json_value(r.DataJson,'$.document') and legacy.ClientCode=cl.Code and legacy.SellerCode=seller.Code
          and legacy.ProductCode=json_value(r.DataJson,'$.product') and convert(date,legacy.SaleAtLocal)=r.SaleDate
        left join dbo.CommercialLegacyHistoricalLinks linked on linked.SourceDataset=legacy.SourceDataset and linked.SourceRow=legacy.SourceRow
        left join dbo.CommercialLegacyHistoricalLinks ByMovement on ByMovement.MovementKey=r.MovementKey
        where r.BatchId=@id
        """;

    public static void MapCommercialHistoricalImports(this WebApplication app,string cs)
    {
        var group=app.MapGroup("/api/commercial-historical-imports").RequireAuthorization(p=>p.RequireRole("Admin"));
        group.MapGet("/template",()=>Results.File(Template([..Required,"ORIGEN_HISTORICO","FILA_HISTORICA"]),
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","plantilla-ventas-historicas.xlsx"));
        group.MapGet("/",async (int? page) =>
        {
            await using var c=new SqlConnection(cs);await c.OpenAsync();
            using var cmd=new SqlCommand("""
                select i.Id,i.FileName,i.CreatedAt,i.AppliedAt,i.AppliedCount,u.UserName,i.CorrectionReason
                from dbo.CommercialHistoricalImports i join dbo.Users u on u.Id=i.ActorUserId
                order by i.CreatedAt desc,i.Id offset @skip rows fetch next 50 rows only
                """,c);
            cmd.Parameters.AddWithValue("@skip",(Math.Clamp(page??1,1,100000)-1)*50);
            using var r=await cmd.ExecuteReaderAsync();var records=new List<object>();
            while(await r.ReadAsync())records.Add(new {id=r.GetGuid(0),file=r.GetString(1),createdAt=r.GetDateTime(2),appliedAt=r.IsDBNull(3)?(DateTime?)null:r.GetDateTime(3),appliedCount=r.IsDBNull(4)?(int?)null:r.GetInt32(4),actor=r.GetString(5),reason=r.IsDBNull(6)?null:r.GetString(6)});
            return Results.Ok(records);
        });

        group.MapPost("/preview",async(IFormFile file,HttpContext h) =>
        {
            if(file.Length is <=0 or > 20_000_000 || Path.GetExtension(file.FileName).ToLowerInvariant() is not (".xls" or ".xlsx"))
                return Results.BadRequest(new{message="Selecciona un Excel de hasta 20 MB."});
            var id=Guid.NewGuid();
            List<ImportRow> rows;
            string hash;
            try
            {
                using var stream=file.OpenReadStream();
                hash=Convert.ToHexString(await SHA256.HashDataAsync(stream,h.RequestAborted));
                if(!stream.CanSeek)return Results.BadRequest(new{message="El archivo no permite una lectura válida."});
                stream.Position=0;
                rows=Parse(stream,id);
            }
            catch(InvalidDataException e){return Results.BadRequest(new{message=e.Message});}
            catch(Exception e) when(e is not OperationCanceledException){return Results.BadRequest(new{message="No se pudo leer el Excel."});}
            if(rows.Count==0)return Results.BadRequest(new{message="El Excel no contiene movimientos."});

            await using var c=new SqlConnection(cs);await c.OpenAsync();
            await using var tx=(SqlTransaction)await c.BeginTransactionAsync();
            using var create=new SqlCommand("insert dbo.CommercialHistoricalImports(Id,FileName,FileHash,ActorUserId) values(@id,@file,@hash,@actor)",c,tx);
            create.Parameters.AddWithValue("@id",id);
            var name=Path.GetFileName(file.FileName);
            create.Parameters.AddWithValue("@file",name[..Math.Min(255,name.Length)]);
            create.Parameters.AddWithValue("@hash",hash);create.Parameters.AddWithValue("@actor",Actor(h));
            await create.ExecuteNonQueryAsync();
            using var table=new DataTable();
            foreach(var (column,type) in new (string,Type)[]{("BatchId",typeof(Guid)),("Line",typeof(int)),("MovementKey",typeof(string)),("PayloadHash",typeof(string)),("DataJson",typeof(string)),("Observation",typeof(string)),("Amount",typeof(decimal)),("SaleDate",typeof(DateTime))})
                table.Columns.Add(column,type);
            foreach(var row in rows)table.Rows.Add(row.Batch,row.Line,row.Key,row.Hash,row.Data,row.Observation,row.Amount,row.Date);
            using var bulk=new SqlBulkCopy(c,SqlBulkCopyOptions.CheckConstraints,tx){DestinationTableName="dbo.CommercialHistoricalImportRows",BulkCopyTimeout=90};
            foreach(DataColumn column in table.Columns)bulk.ColumnMappings.Add(column.ColumnName,column.ColumnName);
            await bulk.WriteToServerAsync(table,h.RequestAborted);
            await tx.CommitAsync();
            return await Preview(c,id,1);
        }).DisableAntiforgery();

        group.MapGet("/{id:guid}",async(Guid id,int? page)=>
        {
            await using var c=new SqlConnection(cs);await c.OpenAsync();
            return await Preview(c,id,page??1);
        });
        group.MapGet("/{id:guid}/rows/{line:int}",async(Guid id,int line)=>
        {
            await using var c=new SqlConnection(cs);await c.OpenAsync();
            using var cmd=new SqlCommand("select DataJson from dbo.CommercialHistoricalImportRows where BatchId=@id and Line=@line",c);
            cmd.Parameters.AddWithValue("@id",id);cmd.Parameters.AddWithValue("@line",line);
            return await cmd.ExecuteScalarAsync() is string payload?Results.Content(payload,"application/json"):Results.NotFound();
        });
        group.MapPost("/{id:guid}/confirm",async(Guid id,ConfirmHistoricalImport input,HttpContext h)=>
        {
            await using var c=new SqlConnection(cs);await c.OpenAsync();
            await using var tx=(SqlTransaction)await c.BeginTransactionAsync(IsolationLevel.Serializable);
            using var batch=new SqlCommand("select convert(bit,case when AppliedAt is null then 0 else 1 end) from dbo.CommercialHistoricalImports with(updlock,holdlock) where Id=@id and ActorUserId=@actor",c,tx);
            batch.Parameters.AddWithValue("@id",id);batch.Parameters.AddWithValue("@actor",Actor(h));
            var applied=await batch.ExecuteScalarAsync();
            if(applied is null)return Results.NotFound();
            if((bool)applied)return Results.Conflict(new{message="La importación ya fue aplicada."});
            var dataset=$"AIRY_{id:N}";
            using(var temp=new SqlCommand("""
                create table #plan (
                    Line int, MovementKey nvarchar(140) COLLATE Latin1_General_100_BIN2,
                    PayloadHash char(64), Amount decimal(19,2), DataJson nvarchar(max),
                    State nvarchar(20), Observation nvarchar(300), CurrentDataset varchar(80),
                    LegacyDataset varchar(80), LegacyRow int
                )
                """,c,tx))await temp.ExecuteNonQueryAsync();
            using var plan=new SqlCommand($"insert #plan {Evaluate};select count(*) from #plan where State=N'Corrección';",c,tx);
            plan.Parameters.AddWithValue("@id",id);
            var corrections=(int)(await plan.ExecuteScalarAsync())!;
            using var token=new SqlCommand($"select {Fingerprint} from #plan",c,tx);
            var fingerprint=(string?)await token.ExecuteScalarAsync();
            if(fingerprint is null || !string.Equals(fingerprint,input.Fingerprint,StringComparison.Ordinal))
                return Results.Conflict(new{message="La vista previa quedó desactualizada. Vuelve a consultarla antes de confirmar."});
            var reason=input.Reason?.Trim()??"";
            if(corrections>0 && (!input.AllowCorrections || reason.Length is < 5 or > 500))
                return Results.Conflict(new{message="La revisión modifica movimientos existentes. Confirma las correcciones con un motivo."});
            using var save=new SqlCommand("""
                if not exists(select 1 from #plan where State in(N'Válido',N'Corrección')) begin select 0;return;end;
                update r set AppliedState=p.State,Observation=p.Observation
                    from dbo.CommercialHistoricalImportRows r join #plan p on p.Line=r.Line where r.BatchId=@id;
                delete #plan where State not in(N'Válido',N'Corrección');
                if exists(select 1 from #plan p join dbo.CommercialHistoricalMovementVersions v on v.MovementKey=p.MovementKey and v.Active=1
                    join dbo.HistoricalSalesLines h on h.SourceDataset=v.SourceDataset and h.SourceRow=v.SourceRow
                    where year(h.SaleAtLocal)<>year(convert(date,json_value(p.DataJson,'$.date'))) or
                          month(h.SaleAtLocal)<>month(convert(date,json_value(p.DataJson,'$.date'))))
                    throw 50141,'Una corrección no puede mover un identificador a otro mes.',1;
                update v set Active=0 from dbo.CommercialHistoricalMovementVersions v join #plan p on p.MovementKey=v.MovementKey where v.Active=1;
                insert dbo.HistoricalSalesLines(
                    SourceDataset,SourceRow,SourceYear,SourceMonth,FamilyCode,FamilyName,BrandGroup,CategoryGroup,
                    ProductCode,ProductDescription,SellerCode,SellerDescription,GlobalSeller,ClientCode,ClientName,InvoiceNumber,
                    Quantity,NetSales,AmountPEN,Margin,SaleAtLocal,ReasonCode,ReasonDescription,Uom,PackFactor,Boxes,Units,
                    Cost,WarehouseCode,SourceStockBoxes,SourceStockUnits,SoldUnits,TimeEstimated)
                select @dataset,p.Line,year(j.SaleDate),month(j.SaleDate),'','','',j.Category,
                    j.ProductCode,coalesce(pr.Description,''),j.SellerCode,s.Name,'',j.ClientCode,cl.Name,j.Document,
                    0,p.Amount,p.Amount,0,dateadd(hour,12,convert(datetime2,j.SaleDate)),'','','',1,0,0,0,'',0,0,0,1
                from #plan p cross apply openjson(p.DataJson) with(
                    SaleDate date '$.date', ClientCode varchar(30) '$.client', SellerCode varchar(30) '$.seller',
                    ProductCode varchar(30) '$.product', Document nvarchar(60) '$.document', Category nvarchar(100) '$.category'
                ) j join dbo.Clients cl on cl.Code=j.ClientCode join dbo.Sellers s on s.Code=j.SellerCode
                left join dbo.Products pr on pr.Code=j.ProductCode;
                if @@rowcount<>(select count(*) from #plan) throw 50142,'Hay códigos de cliente o vendedor sin registrar.',1;
                insert dbo.CommercialHistoricalMovementVersions(SourceDataset,SourceRow,MovementKey,PayloadHash,BatchId,Active)
                    select @dataset,Line,MovementKey,PayloadHash,@id,1 from #plan;
                insert dbo.CommercialLegacyHistoricalLinks(SourceDataset,SourceRow,MovementKey,BatchId,ActorUserId)
                    select p.LegacyDataset,p.LegacyRow,p.MovementKey,@id,@actor from #plan p
                    where p.LegacyDataset is not null and not exists(
                        select 1 from dbo.CommercialLegacyHistoricalLinks x
                        where x.SourceDataset=p.LegacyDataset and x.SourceRow=p.LegacyRow);
                update dbo.CommercialHistoricalImports set AppliedAt=sysutcdatetime(),AppliedCount=(select count(*) from #plan),
                    CorrectionReason=nullif(@reason,'') where Id=@id;
                select count(*) from #plan;
                """,c,tx);
            save.Parameters.AddWithValue("@id",id);save.Parameters.AddWithValue("@dataset",dataset);save.Parameters.AddWithValue("@reason",corrections>0?reason:"");
            save.Parameters.AddWithValue("@actor",Actor(h));
            try
            {
                var count=(int)(await save.ExecuteScalarAsync())!;
                await tx.CommitAsync();
                return Results.Ok(new{applied=count});
            }
            catch(SqlException ex) when(ex.Number is 50141 or 50142 or 1205 or 2601 or 2627)
            {
                return Results.Conflict(new{message=ex.Number is 50141 or 50142?ex.Message:"El histórico cambió durante la confirmación. Revisa la vista previa."});
            }
        });
    }

    private static async Task<IResult> Preview(SqlConnection c,Guid id,int page)
    {
        using var cmd=new SqlCommand($"""
            select FileName,AppliedAt,AppliedCount from dbo.CommercialHistoricalImports where Id=@id;
            select * into #report from ({Evaluate}) x;
            select {Fingerprint} from #report;
            select State,count(*),coalesce(sum(Amount),0) from #report group by State;
            select Line,MovementKey,Amount,State,Observation,json_value(DataJson,'$.document'),json_value(DataJson,'$.date')
            from #report order by Line offset @skip rows fetch next 100 rows only;
            """,c);
        cmd.Parameters.AddWithValue("@id",id);cmd.Parameters.AddWithValue("@skip",(Math.Clamp(page,1,100000)-1)*100);
        using var r=await cmd.ExecuteReaderAsync();
        if(!await r.ReadAsync())return Results.NotFound();
        var file=r.GetString(0);var applied=!r.IsDBNull(1);var appliedCount=r.IsDBNull(2)?0:r.GetInt32(2);
        await r.NextResultAsync();await r.ReadAsync();var fingerprint=r.IsDBNull(0)?null:r.GetString(0);
        await r.NextResultAsync();var totals=new List<object>();
        while(await r.ReadAsync())totals.Add(new{state=r.GetString(0),count=r.GetInt32(1),amount=r.GetDecimal(2)});
        await r.NextResultAsync();var rows=new List<object>();
        string? Str(int n)=>r.IsDBNull(n)?null:r.GetString(n);
        while(await r.ReadAsync())rows.Add(new{line=r.GetInt32(0),key=Str(1),amount=r.IsDBNull(2)?(decimal?)null:r.GetDecimal(2),state=Str(3),observation=Str(4),document=Str(5),date=Str(6)});
        return Results.Ok(new{id,file,applied,appliedCount,fingerprint,totals,rows});
    }

    private static List<ImportRow> Parse(Stream stream,Guid batch)
    {
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
        using var excel=ExcelReaderFactory.CreateReader(stream);
        var rows=new List<ImportRow>();
        var found=false;
        do
        {
            if(!excel.Read())continue;
            string Cell(int i)=>Convert.ToString(excel.GetValue(i),CultureInfo.InvariantCulture)?.Trim()??"";
            var headings=Enumerable.Range(0,excel.FieldCount).Select(i=>Cell(i).ToUpperInvariant()).ToArray();
            if(!Required.All(headings.Contains))continue;
            if(Required.Any(h=>headings.Count(x=>x==h)!=1))throw new InvalidDataException("Hay encabezados obligatorios duplicados.");
            found=true;
            while(excel.Read())
            {
                var raw=Enumerable.Range(0,headings.Length).Select(i=>new{header=headings[i],value=Cell(i)}).ToArray();
                if(raw.All(x=>x.value.Length==0))continue;
                if(rows.Count>=50000)throw new InvalidDataException("Divide la importación en archivos de hasta 50 000 movimientos.");
                var key=Value("ID_MOVIMIENTO");var client=Value("CODIGO_CLIENTE");
                var seller=Value("CODIGO_VENDEDOR");var product=Value("CODIGO_PRODUCTO");
                var document=Value("DOCUMENTO");var category=Value("LINEA");
                var date=Date();var amount=Money("VN");var soles=Money("SOLES");
                var legacyDataset=Optional("ORIGEN_HISTORICO");
                var legacyText=Optional("FILA_HISTORICA");
                var hasLegacy=legacyDataset.Length!=0 || legacyText.Length!=0;
                var validLegacy=int.TryParse(legacyText,NumberStyles.None,CultureInfo.InvariantCulture,out var legacyRow) && legacyRow>0 && legacyDataset.Length is >=1 and <=80;
                var observation=key.Length is <1 or >140?"ID_MOVIMIENTO obligatorio y único, hasta 140 caracteres.":
                    new[]{"ID_MOVIMIENTO","CODIGO_CLIENTE","CODIGO_VENDEDOR","CODIGO_PRODUCTO"}.Any(h=>excel.GetValue(Array.IndexOf(headings,h)) is not string)?"Los identificadores y códigos deben ser celdas de texto.":
                    new[]{client,seller,product}.Any(x=>x.Length is <1 or >30) || document.Length is <1 or >60 || category.Length is <1 or >100?"Completa los códigos, documento y línea respetando sus longitudes.":
                    hasLegacy && !validLegacy?"Completa un origen histórico y un número de fila válidos.":
                    date is null || amount is null || soles is null?"Fecha, VN o SOLES inválidos. Usa fechas Excel o AAAA-MM-DD y montos con hasta dos decimales.":null;
                var data=JsonSerializer.Serialize(new{date=date?.ToString("yyyy-MM-dd"),client,seller,product,document,category,amount,soles,
                    legacyDataset=validLegacy?legacyDataset:null,legacyRow=validLegacy?(int?)legacyRow:null,raw},Json);
                var canonical=JsonSerializer.Serialize(new{date,client,seller,product,document,category,amount,soles,
                    extra=raw.Where(x=>!Required.Contains(x.header) && x.header is not ("ORIGEN_HISTORICO" or "FILA_HISTORICA") && x.value.Length>0)
                        .OrderBy(x=>x.header,StringComparer.Ordinal).ThenBy(x=>x.value,StringComparer.Ordinal)},Json);
                var hash=Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(canonical)));
                rows.Add(new(batch,rows.Count+1,key.Length<=140?key:null,hash,data,observation,amount,date));
            }
            string Value(string heading)=>Cell(Array.IndexOf(headings,heading));
            string Optional(string heading)=>Array.IndexOf(headings,heading) is var i && i>=0?Cell(i):"";
            decimal? Money(string heading)
            {
                var value=excel.GetValue(Array.IndexOf(headings,heading));
                if(value is not double and not decimal and not int and not long and not string)return null;
                var text=Convert.ToString(value,CultureInfo.InvariantCulture);
                const NumberStyles style=NumberStyles.AllowLeadingSign|NumberStyles.AllowDecimalPoint;
                if(!decimal.TryParse(text,style,CultureInfo.InvariantCulture,out var number) &&
                   !decimal.TryParse(text,style,CultureInfo.GetCultureInfo("es-PE"),out number))return null;
                return Math.Abs(number)<100000000000000000m && number==decimal.Round(number,2)?number:null;
            }
            DateTime? Date()
            {
                var value=excel.GetValue(Array.IndexOf(headings,"FECHA"));
                var date=value is DateTime d?d:DateTime.TryParseExact(Value("FECHA"),"yyyy-MM-dd",CultureInfo.InvariantCulture,DateTimeStyles.None,out var parsed)?parsed:default;
                return date.Year is >=1900 and <=2200?date.Date:null;
            }
        }while(excel.NextResult());
        if(!found)throw new InvalidDataException($"Encabezados requeridos: {string.Join(", ",Required)}.");
        var repeated=rows.Where(r=>r.Key is not null).GroupBy(r=>r.Key,StringComparer.Ordinal).Where(g=>g.Count()>1).Select(g=>g.Key).ToHashSet(StringComparer.Ordinal);
        return rows.Select(r=>repeated.Contains(r.Key)?r with { Observation="ID_MOVIMIENTO repetido dentro del archivo." }:r).ToList();
    }

    private static int Actor(HttpContext h)=>int.Parse(h.User.FindFirst("uid")!.Value);
    private const string Fingerprint = """
        convert(char(64),hashbytes('SHA2_256',string_agg(convert(nvarchar(max),concat(Line,':',State,':',CurrentDataset)),N'|')
            within group (order by Line)),2)
        """;
    internal static byte[] Template(string[] headings,IReadOnlyList<string[]>? rows=null,bool numericLast=false)
    {
        using var output=new MemoryStream();
        using(var zip=new ZipArchive(output,ZipArchiveMode.Create,true))
        {
            Add("[Content_Types].xml","""
                <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
                <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
                <Default Extension="xml" ContentType="application/xml"/>
                <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
                <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
                <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
                </Types>
                """);
            Add("_rels/.rels","""
                <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
                <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
                </Relationships>
                """);
            Add("xl/workbook.xml","""
                <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
                <sheets><sheet name="Datos" sheetId="1" r:id="rId1"/></sheets></workbook>
                """);
            Add("xl/_rels/workbook.xml.rels","""
                <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
                <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
                <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
                </Relationships>
                """);
            Add("xl/styles.xml","""
                <styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
                <fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>
                <fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
                <borders count="1"><border/></borders>
                <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
                <cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>
                <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
                </styleSheet>
                """);
            var sheetRows=new StringBuilder();
            WriteRow(headings,1);
            if(rows is not null)
                for(var i=0;i<rows.Count;i++)WriteRow(rows[i],i+2);
            Add("xl/worksheets/sheet1.xml",$"""
                <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
                <dimension ref="A1:{(char)('A'+headings.Length-1)}{(rows?.Count??0)+1}"/>
                <cols><col min="1" max="{headings.Length}" width="22" style="1" customWidth="1"/></cols>
                <sheetData>{sheetRows}</sheetData></worksheet>
                """);
            void WriteRow(string[] values,int number)
            {
                sheetRows.Append($"<row r=\"{number}\">");
                for(var i=0;i<values.Length;i++)
                {
                    var clean=new string(values[i].Where(System.Xml.XmlConvert.IsXmlChar).ToArray());
                    var cell=$"{(char)('A'+i)}{number}";
                    if(numericLast && number>1 && i==values.Length-1 && decimal.TryParse(clean,NumberStyles.Number,CultureInfo.InvariantCulture,out var amount))
                        sheetRows.Append($"<c r=\"{cell}\" s=\"0\"><v>{amount.ToString(CultureInfo.InvariantCulture)}</v></c>");
                    else
                        sheetRows.Append($"<c r=\"{cell}\" t=\"inlineStr\"><is><t xml:space=\"preserve\">{System.Security.SecurityElement.Escape(clean)}</t></is></c>");
                }
                sheetRows.Append("</row>");
            }
            void Add(string name,string text)
            {
                using var writer=new StreamWriter(zip.CreateEntry(name).Open(),new UTF8Encoding(false));
                writer.Write(text);
            }
        }
        return output.ToArray();
    }
    private sealed record ImportRow(Guid Batch,int Line,string? Key,string Hash,string Data,string? Observation,decimal? Amount,DateTime? Date);
}

public sealed record ConfirmHistoricalImport(bool AllowCorrections,string? Reason,string? Fingerprint);
