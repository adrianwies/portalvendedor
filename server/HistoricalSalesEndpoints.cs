using Microsoft.AspNetCore.Authorization;
using Microsoft.Data.SqlClient;

public static class HistoricalSalesEndpoints
{
 public static void MapHistoricalSales(this WebApplication app,string connectionString)
 {
  app.MapGet("/api/workflow/historical-documents",async(DateTime? from,DateTime? to,string? q,string? area,HttpContext h)=>
  {
   if(!h.User.IsInRole("Admin")&&!h.User.IsInRole("Seller"))return Results.Forbid();
   var uid=int.Parse(h.User.FindFirst("uid")!.Value);var admin=h.User.IsInRole("Admin");
   var start=(from??new DateTime(2025,11,1)).Date;var end=(to??new DateTime(2025,12,31)).Date;
   if(end<start)return Results.BadRequest(new{message="El rango de fechas no es válido."});
   area=(area??"").Trim().ToUpperInvariant();if(area is not ("" or "ALIMENTOS" or "LIMPIEZA"))return Results.BadRequest(new{message="Área histórica no válida."});
   await using var c=new SqlConnection(connectionString);await c.OpenAsync();
   var sql="""
select d.SourceDataset,d.InvoiceNumber,d.ClientCode,d.SellerCode,d.SaleDate,d.ReasonCode,d.ReasonDescription,d.ClientName,d.LineCount,d.NetAmountPEN,isnull(r.CurrentReportSeller,r.SellerDescription),isnull(r.ReportArea,'')
from vw_HistoricalSalesResolvedDocuments d
outer apply(select top 1 x.CurrentReportSeller,x.SellerDescription,x.ReportArea from vw_HistoricalSalesResolved x where x.SourceDataset=d.SourceDataset and x.InvoiceNumber=d.InvoiceNumber and x.ClientCode=d.ClientCode and x.SellerCode=d.SellerCode and cast(x.SaleAtLocal as date)=d.SaleDate and x.ReasonCode=d.ReasonCode order by x.SourceRow) r
where d.SaleDate between @from and @to
and (@admin=1 or d.AssignedUserId=@uid or exists(select 1 from UserSellerCodes usc where usc.UserId=@uid and usc.SellerCode=d.SellerCode))
and (@q='' or d.InvoiceNumber like @like or d.ClientCode like @like or d.ClientName like @like or d.SellerCode like @like)
and (@area='' or exists(select 1 from vw_HistoricalSalesResolved x where x.SourceDataset=d.SourceDataset and x.InvoiceNumber=d.InvoiceNumber and x.ClientCode=d.ClientCode and x.SellerCode=d.SellerCode and cast(x.SaleAtLocal as date)=d.SaleDate and x.ReasonCode=d.ReasonCode and x.ReportArea=@area))
order by d.SaleDate desc,d.InvoiceNumber desc
""";
   await using var cmd=new SqlCommand(sql,c);cmd.Parameters.AddWithValue("@from",start);cmd.Parameters.AddWithValue("@to",end);cmd.Parameters.AddWithValue("@admin",admin);cmd.Parameters.AddWithValue("@uid",uid);cmd.Parameters.AddWithValue("@q",q?.Trim()??"");cmd.Parameters.AddWithValue("@like","%"+(q?.Trim()??"")+"%");cmd.Parameters.AddWithValue("@area",area);
   await using var r=await cmd.ExecuteReaderAsync();var rows=new List<object>();while(await r.ReadAsync())rows.Add(new{sourceDataset=r.GetString(0),invoiceNumber=r.GetString(1),clientCode=r.GetString(2),sellerCode=r.GetString(3),saleDate=r.GetDateTime(4),reasonCode=r.GetString(5),reasonDescription=r.GetString(6),clientName=r.GetString(7),lineCount=r.GetInt64(8),netAmountPEN=r.GetDecimal(9),sellerName=r.GetString(10),area=r.GetString(11),readOnly=true,timeEstimated=true});return Results.Ok(rows);
  }).RequireAuthorization(new AuthorizeAttribute{Roles="Admin,Seller"});

  app.MapGet("/api/workflow/historical-documents/detail",async(string sourceDataset,string invoiceNumber,string clientCode,string sellerCode,DateTime saleDate,string reasonCode,HttpContext h)=>
  {
   if(!h.User.IsInRole("Admin")&&!h.User.IsInRole("Seller"))return Results.Forbid();
   var uid=int.Parse(h.User.FindFirst("uid")!.Value);var admin=h.User.IsInRole("Admin");await using var c=new SqlConnection(connectionString);await c.OpenAsync();
   var accessSql="""select count(*) from vw_HistoricalSalesResolvedDocuments d where d.SourceDataset=@dataset and d.InvoiceNumber=@invoice and d.ClientCode=@client and d.SellerCode=@seller and d.SaleDate=@date and d.ReasonCode=@reason and (@admin=1 or d.AssignedUserId=@uid or exists(select 1 from UserSellerCodes usc where usc.UserId=@uid and usc.SellerCode=d.SellerCode))""";
   await using(var access=new SqlCommand(accessSql,c)){access.Parameters.AddWithValue("@dataset",sourceDataset);access.Parameters.AddWithValue("@invoice",invoiceNumber);access.Parameters.AddWithValue("@client",clientCode);access.Parameters.AddWithValue("@seller",sellerCode);access.Parameters.AddWithValue("@date",saleDate.Date);access.Parameters.AddWithValue("@reason",reasonCode);access.Parameters.AddWithValue("@admin",admin);access.Parameters.AddWithValue("@uid",uid);if((int)(await access.ExecuteScalarAsync())! ==0)return Results.NotFound();}
   var sql="""select SourceRow,ProductCode,ProductDescription,BrandGroup,ReportArea,Quantity,AmountPEN,Uom,PackFactor,Boxes,Units,SaleAtLocal,ReasonDescription,ClientName,CurrentReportSeller from vw_HistoricalSalesResolved where SourceDataset=@dataset and InvoiceNumber=@invoice and ClientCode=@client and SellerCode=@seller and cast(SaleAtLocal as date)=@date and ReasonCode=@reason order by SourceRow""";
   await using var cmd=new SqlCommand(sql,c);cmd.Parameters.AddWithValue("@dataset",sourceDataset);cmd.Parameters.AddWithValue("@invoice",invoiceNumber);cmd.Parameters.AddWithValue("@client",clientCode);cmd.Parameters.AddWithValue("@seller",sellerCode);cmd.Parameters.AddWithValue("@date",saleDate.Date);cmd.Parameters.AddWithValue("@reason",reasonCode);await using var r=await cmd.ExecuteReaderAsync();var items=new List<object>();string clientName="",sellerName="",reason="";DateTime createdAt=saleDate.Date.AddHours(12);decimal total=0;while(await r.ReadAsync()){clientName=r.GetString(13);sellerName=r.IsDBNull(14)?sellerCode:r.GetString(14);reason=r.GetString(12);createdAt=r.GetDateTime(11);var amount=r.GetDecimal(6);total+=amount;items.Add(new{sourceRow=r.GetInt32(0),productCode=r.GetString(1),description=r.GetString(2),brand=r.GetString(3),area=r.GetString(4),quantity=r.GetDecimal(5),amountPEN=amount,uom=r.GetString(7),pack=r.GetInt32(8),boxes=r.GetDecimal(9),units=r.GetDecimal(10)});}return Results.Ok(new{invoiceNumber,clientCode,clientName,sellerCode,sellerName,createdAt,reasonCode,reasonDescription=reason,total,items,readOnly=true,timeEstimated=true});
  }).RequireAuthorization(new AuthorizeAttribute{Roles="Admin,Seller"});
 }
}
