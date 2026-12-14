using System.Globalization;
using Microsoft.Data.SqlClient;

internal static class CommercialSalesDocuments
{
    internal static void Map(WebApplication app, string connectionString)
    {
        app.MapGet("/api/reports/commercial-sales-documents", async (
            DateOnly from, DateOnly to, DateOnly? start, DateOnly? end, DateOnly? portfolioDate, bool? original,
            string? column, string? search, int? page, int? pageSize, bool? export, bool? includeAlimentos, bool? includeLimpieza,
            int? layoutVersion, string? sort, bool? ascending, string? documentKey, HttpContext http) =>
        {
            var first = start ?? from;
            var last = end ?? to;
            if (from.Year < 1900 || to.Year > 2200 || to < from || to.DayNumber - from.DayNumber > 366 ||
                first < from || last > to || first > last)
                return Results.BadRequest(new { message = "El rango de fechas debe pertenecer al periodo consultado." });

            var actor = int.Parse(http.User.FindFirst("uid")!.Value);
            var all = http.User.IsInRole("Admin") || http.User.IsInRole("Approver") &&
                http.User.FindFirst("approval_area")?.Value is "Commercial" or "Alfredo";
            var own = $"USER:{actor}";
            if ((!all && (!http.User.IsInRole("Seller") || column is not null && column != own)) ||
                (string.Equals(column, "UNCLASSIFIED", StringComparison.OrdinalIgnoreCase) && !http.User.IsInRole("Admin")))
                return Results.Forbid();

            await using var connection = new SqlConnection(connectionString);
            await connection.OpenAsync(http.RequestAborted);
            var layout = await CommercialTrackingLayout.Read(connection, version: layoutVersion);
            if (layout.Version < 0) return Results.NotFound();
            var sortColumn = sort switch
            {
                "order" => "OrderNumber", "document" => "Document", "client" => "Client",
                "seller" => "Seller", "amount" => "Amount", _ => "SaleDate"
            };
            var direction = ascending == true ? "asc" : "desc";
            using var command = new SqlCommand($"""
                set nocount on;
                select ident.DocumentKey, cast(m.SaleAtLocal as date) SaleDate, identityFields.Invoice,
                    identityFields.ClientCode, m.ClientName Client, m.ProductCode, m.ProductDescription Product,
                    m.Amount, historical.Quantity, historical.Uom, historical.Boxes,historical.Units,
                    oi.OrderId, m.SourceDataset, m.SourceRow,reference.Number HistoricalReference,reference.IsAdjustment,
                    reference.ReferenceDate,
                    coalesce(nullif(seller.UserName,''),nullif(trim(m.OriginalSellerName),''),nullif(trim(m.OriginalSellerCode),'')) Seller
                into #lines
                from dbo.fn_CommercialMovements(@from,@until,@portfolio,@original) m
                {CommercialTrackingLayout.MovementProjection}
                left join dbo.OrderItems oi on m.SourceDataset='PEDIDOS' and oi.Id=m.SourceRow
                left join dbo.HistoricalSalesLines historical on m.SourceDataset<>'PEDIDOS'
                    and historical.SourceDataset=m.SourceDataset and historical.SourceRow=m.SourceRow
                left join dbo.HistoricalOrderReferenceLines referenceLine on referenceLine.SourceDataset=historical.SourceDataset
                    and referenceLine.SourceRow=historical.SourceRow
                left join dbo.HistoricalOrderReferences reference on reference.Id=referenceLine.ReferenceId
                left join dbo.Users seller on m.ColumnKey=concat('USER:',seller.Id)
                cross apply (values(nullif(upper(trim(m.InvoiceNumber)),''),upper(trim(m.ClientCode)))) identityFields(Invoice,ClientCode)
                cross apply (values(convert(varchar(64),hashbytes('SHA2_256',
                    case when oi.OrderId is not null then concat('Order:',oi.OrderId)
                         when reference.Id is not null then concat('HistoricalReference:',reference.Id)
                         when identityFields.Invoice is not null then concat('Invoice:',len(identityFields.ClientCode),':',identityFields.ClientCode,':',identityFields.Invoice)
                         else concat('Line:',m.SourceDataset,':',m.SourceRow) end),2))) ident(DocumentKey)
                where (@column='' or display.ColumnKey=@column)
                    and (@food=1 or display.ColumnKey<>'BRAND:ALIMENTOS') and (@cleaning=1 or display.ColumnKey<>'BRAND:LIMPIEZA');

                if @key<>''
                begin
                    select ProductCode,Product,Quantity,Uom,Amount,Boxes,Units from #lines
                    where DocumentKey=@key and SourceDataset<>'PEDIDOS' order by Product,SourceDataset,SourceRow;
                    return;
                end;

                select DocumentKey,min(SaleDate) SaleDate,max(Invoice) Invoice,max(ClientCode) ClientCode,max(Client) Client,
                    case when count(distinct Seller)>1 then N'Varios vendedores' else max(Seller) end Seller,
                    sum(Amount) Amount,max(OrderId) OperationalOrder,
                    max(HistoricalReference) HistoricalReference,max(convert(tinyint,IsAdjustment)) IsAdjustment,
                    min(ReferenceDate) ReferenceDate
                into #groups from #lines group by DocumentKey;

                select g.DocumentKey,g.SaleDate,coalesce(ord.Number,g.HistoricalReference) OrderNumber,
                    case when g.OperationalOrder is not null then invoice.InvoiceNumber else g.Invoice end Document,
                    g.Client,g.Seller,g.Amount,ord.Id OrderId,convert(bit,case when g.OperationalOrder is null then 1 else 0 end) IsHistorical,
                    isnull(g.IsAdjustment,0) IsAdjustment,g.ReferenceDate
                into #documents
                from #groups g
                outer apply (
                    select min(i.OrderId) Id
                    from dbo.OrderInvoices i join dbo.Orders o on o.Id=i.OrderId join dbo.Clients c on c.Id=o.ClientId
                    where g.OperationalOrder is null and isnull(g.IsAdjustment,0)=0
                        and i.Status='Active' and upper(trim(i.InvoiceNumber))=g.Invoice
                        and upper(trim(coalesce(nullif(o.ClientCode,''),c.Code)))=g.ClientCode
                    having count(distinct i.OrderId)=1
                ) link
                left join dbo.Orders ord on ord.Id=coalesce(g.OperationalOrder,link.Id) and (@all=1 or ord.SellerId=@actor)
                left join dbo.OrderInvoices invoice on invoice.OrderId=g.OperationalOrder and invoice.Status='Active';

                select count_big(*),coalesce(sum(Amount),0) from #documents;
                select * into #results
                from #documents
                where SaleDate between @first and @last
                    and (@search=N'' or charindex(@search,OrderNumber collate Latin1_General_100_CI_AI)>0
                        or charindex(@search,Document collate Latin1_General_100_CI_AI)>0
                        or charindex(@search,Client collate Latin1_General_100_CI_AI)>0);
                select count_big(*),coalesce(sum(Amount),0) from #results;
                select DocumentKey,SaleDate,OrderNumber,Document,Client,Seller,Amount,OrderId,IsHistorical,IsAdjustment,ReferenceDate
                from #results order by {sortColumn} {direction},DocumentKey
                offset @skip rows fetch next @take rows only;
                """, connection);
            command.Parameters.AddWithValue("@from", from.ToDateTime(TimeOnly.MinValue));
            command.Parameters.AddWithValue("@until", to.AddDays(1).ToDateTime(TimeOnly.MinValue));
            command.Parameters.AddWithValue("@first", first.ToDateTime(TimeOnly.MinValue));
            command.Parameters.AddWithValue("@last", last.ToDateTime(TimeOnly.MinValue));
            command.Parameters.AddWithValue("@portfolio", (portfolioDate ?? CommercialPortfolioEndpoints.Today()).ToDateTime(TimeOnly.MinValue));
            command.Parameters.AddWithValue("@original", original ?? false);
            command.Parameters.AddWithValue("@column", all ? column ?? "" : own);
            command.Parameters.AddWithValue("@food", includeAlimentos ?? true);
            command.Parameters.AddWithValue("@cleaning", includeLimpieza ?? true);
            command.Parameters.AddWithValue("@all", all);
            command.Parameters.AddWithValue("@actor", actor);
            command.Parameters.AddWithValue("@search", (search ?? "").Trim()[..Math.Min((search ?? "").Trim().Length,150)]);
            command.Parameters.AddWithValue("@key", documentKey ?? "");
            var rowsPerPage = pageSize is 10 or 25 or 50 ? pageSize.Value : 10;
            command.Parameters.AddWithValue("@skip", export == true ? 0 : (Math.Clamp(page ?? 1,1,100000)-1)*rowsPerPage);
            command.Parameters.AddWithValue("@take", export == true ? 50000 : rowsPerPage);
            CommercialTrackingLayout.Bind(command, layout, all ? 0 : actor);

            using var reader = await command.ExecuteReaderAsync(http.RequestAborted);
            string? Text(int index) => reader.IsDBNull(index) ? null : reader.GetString(index);
            if (!string.IsNullOrEmpty(documentKey))
            {
                var lines = new List<object>();
                while (await reader.ReadAsync(http.RequestAborted))
                    lines.Add(new { code=Text(0), product=Text(1), quantity=reader.IsDBNull(2)?(decimal?)null:reader.GetDecimal(2), uom=Text(3), amount=reader.GetDecimal(4),
                        boxes=reader.IsDBNull(5)?(decimal?)null:reader.GetDecimal(5),units=reader.IsDBNull(6)?(decimal?)null:reader.GetDecimal(6) });
                return lines.Count == 0 ? Results.NotFound() : Results.Ok(lines);
            }
            await reader.ReadAsync(http.RequestAborted);
            var totalCount = reader.GetInt64(0);
            var total = reader.GetDecimal(1);
            await reader.NextResultAsync(http.RequestAborted);
            await reader.ReadAsync(http.RequestAborted);
            var count = reader.GetInt64(0);
            var amount = reader.GetDecimal(1);
            if (export == true && count > 50000) return Results.BadRequest(new { message="Reduce el periodo para exportar hasta 50 000 documentos." });
            await reader.NextResultAsync(http.RequestAborted);
            var rows = new List<object>();
            var excel = new List<string[]>();
            var includeSeller = column is null or "BRAND:AUTOSERVICIOS" or "BRAND:OFICINA" or "BRAND:ALIMENTOS" or "BRAND:LIMPIEZA" or "BRAND:OTROS";
            while (await reader.ReadAsync(http.RequestAborted))
            {
                var date = reader.GetDateTime(1).ToString("yyyy-MM-dd");
                if (export == true)
                    excel.Add(includeSeller
                        ? [date,Text(2)??"",Text(3)??"",Text(4)??"",Text(5)??"",reader.GetDecimal(6).ToString("0.00",CultureInfo.InvariantCulture)]
                        : [date,Text(2)??"",Text(3)??"",Text(4)??"",reader.GetDecimal(6).ToString("0.00",CultureInfo.InvariantCulture)]);
                else rows.Add(new { key=Text(0), date, orderNumber=Text(2), document=Text(3), client=Text(4), seller=Text(5), amount=reader.GetDecimal(6),
                    orderId=reader.IsDBNull(7)?(int?)null:reader.GetInt32(7), historical=reader.GetBoolean(8),
                    adjustment=Convert.ToInt32(reader.GetValue(9))==1, referenceDate=reader.IsDBNull(10)?null:reader.GetDateTime(10).ToString("yyyy-MM-dd") });
            }
            if (export == true)
                return Results.File(CommercialHistoricalImports.Template(includeSeller
                    ? ["Fecha de venta","N.º de orden","Documento","Cliente","Vendedor","Importe neto (S/)"]
                    : ["Fecha de venta","N.º de orden","Documento","Cliente","Importe neto (S/)"],excel,numericLast:true),
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",$"ventas-documentos-{first:yyyy-MM-dd}-{last:yyyy-MM-dd}.xlsx");
            return Results.Ok(new { rows,count,amount,totalCount,total });
        }).RequireAuthorization();
    }
}
