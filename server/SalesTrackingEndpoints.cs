using Microsoft.AspNetCore.Authorization;
using Microsoft.Data.SqlClient;
using System.Text.Json;
using System.Text.Json.Nodes;

public static class SalesTrackingEndpoints
{
 private static readonly JsonSerializerOptions ClosureJson = new(JsonSerializerDefaults.Web);
 public static void MapSalesTracking(this WebApplication app,string cs)
 {
  app.MapGet("/api/reports/sales-tracking",async(int year,int month,DateTime? cutoff,bool? includeAlimentos,bool? includeLimpieza,int? comparisonYear,string? mode,DateOnly? portfolioDate,HttpContext h)=>
  {
   var invalid=Validate(year,month,cutoff);if(invalid is not null)return invalid;var uid=Uid(h);var permissions=Perms(h);var selected=Cutoff(year,month,cutoff);
   await using var c=new SqlConnection(cs);await c.OpenAsync();var period=await FindPeriod(c,year,month);if(period is not null&&cutoff is null)selected=period.Value.Cutoff;
   var comparison=comparisonYear??year-1;
   if(comparison is < 1900 or > 2200 || mode is not (null or "current" or "original"))
       return Results.BadRequest(new{message="Selecciona un año de comparación y un modo válidos."});
   var original=mode=="original";
   return Results.Ok(await BuildCommercialReport(c,null,uid,permissions,year,month,selected,comparison,portfolioDate,original,includeAlimentos,includeLimpieza,period));
  }).RequireAuthorization();

  app.MapPut("/api/reports/sales-tracking/{columnKey}",async(string columnKey,SalesTrackingEntryInput x,HttpContext h)=>
  {
   var invalid=Validate(x.Year,x.Month,x.CutoffDate);if(invalid is not null)return invalid;if(new[]{x.Quota,x.Confirmed,x.Opportunity,x.NoOrders}.Any(v=>v<0))return Results.BadRequest(new{message="Los importes no pueden ser negativos."});
   columnKey=Uri.UnescapeDataString(columnKey).Trim().ToUpperInvariant();var uid=Uid(h);var p=Perms(h);await using var c=new SqlConnection(cs);await c.OpenAsync();var owns=await OwnsColumn(c,uid,columnKey);var manual=p.IsAdmin||owns;if(!manual&&!p.CanManageQuota)return Results.Forbid();
   await using var tx=(SqlTransaction)await c.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);try{var period=await GetPeriod(c,tx,x.Year,x.Month,Cutoff(x.Year,x.Month,x.CutoffDate),uid);if(period.Status=="Closed"){await tx.RollbackAsync();return Results.Conflict(new{message="El periodo está cerrado."});}if(columnKey=="BRAND:OTROS"&&(await CommercialTrackingLayout.Read(c,tx)).Items.Any(x=>x.InOthers==true))
       return Results.Conflict(new{message="Otros es una suma de vendedores. Edita el registro individual."});
   var current=await LoadEntry(c,tx,period.Id,columnKey);var next=new Entry(p.CanManageQuota?x.Quota:current.Quota,manual?x.Confirmed:current.Confirmed,manual?x.Opportunity:current.Opportunity,manual?x.NoOrders:current.NoOrders,DateTime.UtcNow,"");await Upsert(c,tx,period.Id,columnKey,next,uid);await Audit(c,tx,period.Id,columnKey,"Updated",next,Cutoff(x.Year,x.Month,x.CutoffDate),uid);await UpdateCutoff(c,tx,period.Id,Cutoff(x.Year,x.Month,x.CutoffDate),uid);await tx.CommitAsync();return Results.Ok(new{saved=true});}catch(SqlException){await tx.RollbackAsync();return Results.Conflict(new{message="El registro cambió. Actualiza la vista e inténtalo nuevamente."});}
  }).RequireAuthorization();

  app.MapGet("/api/reports/sales-tracking/closures",async(int year,int month,HttpContext h)=>
  {
   if(Validate(year,month,null) is { } invalid)return invalid;
   if(!Perms(h).CanSeeAll && !h.User.IsInRole("Seller"))return Results.Forbid();
   await using var c=new SqlConnection(cs);await c.OpenAsync();
   using var cmd=new SqlCommand("""
       select v.Id,v.Version,v.Cutoff,v.ComparisonYear,v.PortfolioDate,v.ClosedAt,u.UserName
       from dbo.CommercialTrackingClosures v join dbo.SalesTrackingPeriods p on p.Id=v.PeriodId
       join dbo.Users u on u.Id=v.ActorUserId where p.Year=@year and p.Month=@month order by v.Version desc
       """,c);
   cmd.Parameters.AddWithValue("@year",year);cmd.Parameters.AddWithValue("@month",month);
   using var r=await cmd.ExecuteReaderAsync();var rows=new List<object>();
   while(await r.ReadAsync())rows.Add(new{id=r.GetInt64(0),version=r.GetInt32(1),cutoff=r.GetDateTime(2).ToString("yyyy-MM-dd"),comparisonYear=r.GetInt16(3),portfolioDate=r.GetDateTime(4).ToString("yyyy-MM-dd"),closedAt=r.GetDateTime(5),actor=r.GetString(6)});
   return Results.Ok(rows);
  }).RequireAuthorization();

  app.MapGet("/api/reports/sales-tracking/closures/{id:long}",async(long id,HttpContext h)=>
  {
   var permissions=Perms(h);
   if(!permissions.CanSeeAll && !h.User.IsInRole("Seller"))return Results.Forbid();
   await using var c=new SqlConnection(cs);await c.OpenAsync();
   using var cmd=new SqlCommand("select ReportJson from dbo.CommercialTrackingClosures where Id=@id",c);
   cmd.Parameters.AddWithValue("@id",id);
   if(await cmd.ExecuteScalarAsync() is not string json)return Results.NotFound();
   var document=JsonNode.Parse(json)!.AsObject();
   var uid=Uid(h);
   var rows=(!permissions.CanSeeAll?document["personalRows"]??document["rows"]:document["rows"])!.Deserialize<List<TrackingRow>>(ClosureJson)!;
   document.Remove("personalRows");
   foreach(var row in rows.ToArray())
   {
       var i=rows.IndexOf(row);
       rows[i]=row with { Mine=row.Code==$"USER:{uid}" };
   }
   if(!permissions.CanSeeAll)
   {
       rows=rows.Where(r=>r.Mine).ToList();
       document["totals"]=JsonSerializer.SerializeToNode(Totals(rows),ClosureJson);
       document["issues"]=JsonSerializer.SerializeToNode(new{unassignedCodes=0,unassignedAmount=0,codes=""},ClosureJson);
   }
   document["rows"]=JsonSerializer.SerializeToNode(rows,ClosureJson);
   document["permissions"]=JsonSerializer.SerializeToNode(permissions with {CanClose=false,CanReopen=false,CanManageQuota=false},ClosureJson);
   return Results.Ok(document);
  }).RequireAuthorization();

  app.MapPut("/api/reports/sales-tracking/period/status",async(SalesTrackingPeriodInput x,HttpContext h)=>
  {
   if(Validate(x.Year,x.Month,x.CutoffDate) is { } invalid)return invalid;
   var comparison=x.ComparisonYear??x.Year-1;
   if(comparison is < 1900 or > 2200)return Results.BadRequest(new{message="Año de comparación inválido."});
   var p=Perms(h);var target=x.Status=="Closed"?"Closed":x.Status=="Open"?"Open":"";if(target==""||target=="Closed"&&!p.CanClose||target=="Open"&&!p.CanReopen)return Results.Forbid();var uid=Uid(h);await using var c=new SqlConnection(cs);await c.OpenAsync();await using var tx=(SqlTransaction)await c.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);var period=await GetPeriod(c,tx,x.Year,x.Month,Cutoff(x.Year,x.Month,x.CutoffDate),uid);if(period.Status==target)return Results.Conflict(new{message="El periodo ya se encuentra en ese estado."});await using(var cmd=new SqlCommand("update SalesTrackingPeriods set Status=@s,CutoffDate=@d,UpdatedByUserId=@u,UpdatedAt=sysutcdatetime(),ClosedByUserId=case when @s='Closed' then @u else null end,ClosedAt=case when @s='Closed' then sysutcdatetime() else null end where Id=@id",c,tx)){cmd.Parameters.AddWithValue("@s",target);cmd.Parameters.AddWithValue("@d",Cutoff(x.Year,x.Month,x.CutoffDate));cmd.Parameters.AddWithValue("@u",uid);cmd.Parameters.AddWithValue("@id",period.Id);await cmd.ExecuteNonQueryAsync();}await Audit(c,tx,period.Id,null,target=="Closed"?"Closed":"Reopened",null,Cutoff(x.Year,x.Month,x.CutoffDate),uid);if(target=="Closed")await SaveCommercialClosure(c,tx,period.Id,x.Year,x.Month,Cutoff(x.Year,x.Month,x.CutoffDate),comparison,x.PortfolioDate??CommercialPortfolioEndpoints.Today(),uid,p);await tx.CommitAsync();return Results.Ok(new{saved=true,status=target});
  }).RequireAuthorization();

  app.MapGet("/api/reports/sales-tracking/{columnKey}/history",async(string columnKey,HttpContext h)=>
  {var uid=Uid(h);var p=Perms(h);columnKey=Uri.UnescapeDataString(columnKey);await using var c=new SqlConnection(cs);await c.OpenAsync();if(!p.CanSeeAll&&!await OwnsColumn(c,uid,columnKey))return Results.Forbid();await using var cmd=new SqlCommand("select top 100 p.Year,p.Month,a.CutoffDate,a.Action,a.Quota,a.Confirmed,a.Opportunity,a.NoOrders,u.UserName,a.CreatedAt from SalesTrackingGroupAudit a join SalesTrackingPeriods p on p.Id=a.PeriodId join Users u on u.Id=a.ActorUserId where a.ColumnKey=@key order by a.CreatedAt desc",c);cmd.Parameters.AddWithValue("@key",columnKey);await using var r=await cmd.ExecuteReaderAsync();var list=new List<object>();while(await r.ReadAsync())list.Add(new{year=r.GetInt16(0),month=r.GetByte(1),cutoffDate=r.GetDateTime(2),action=r.GetString(3),quota=r.IsDBNull(4)?null:(decimal?)r.GetDecimal(4),confirmed=r.IsDBNull(5)?null:(decimal?)r.GetDecimal(5),opportunity=r.IsDBNull(6)?null:(decimal?)r.GetDecimal(6),noOrders=r.IsDBNull(7)?null:(decimal?)r.GetDecimal(7),actor=r.GetString(8),createdAt=DateTime.SpecifyKind(r.GetDateTime(9),DateTimeKind.Utc)});return Results.Ok(list);}).RequireAuthorization();

  app.MapGet("/api/reports/sales-tracking/groups",async(HttpContext h)=>{await using var c=new SqlConnection(cs);await c.OpenAsync();var sql="""
select g.Id,g.Name,g.GroupType,isnull(string_agg(gc.SellerCode,'|'),'') Codes from SalesTrackingGroups g left join SalesTrackingGroupCodes gc on gc.GroupId=g.Id where g.Active=1 group by g.Id,g.Name,g.GroupType order by case when g.GroupType='Retail' then 1 else 0 end,g.Name;
with historical as(select SellerCode,max(SellerDescription) SellerDescription,max(GlobalSeller) GlobalSeller from HistoricalSalesLines group by SellerCode), codes as(select s.Code,s.Name,h.GlobalSeller,convert(bit,case when h.SellerCode is null then 0 else 1 end) Historical from Sellers s left join historical h on h.SellerCode=s.Code where s.Active=1 union all select h.SellerCode,h.SellerDescription,h.GlobalSeller,convert(bit,1) from historical h where not exists(select 1 from Sellers s where s.Code=h.SellerCode)) select x.Code,x.Name,gc.GroupId,x.Historical,isnull(x.GlobalSeller,''),isnull(string_agg(concat(u.UserName,' (',u.Role,')'),'|'),'') Users from codes x left join SalesTrackingGroupCodes gc on gc.SellerCode=x.Code left join UserSellerCodes usc on usc.SellerCode=x.Code left join Users u on u.Id=usc.UserId and u.Active=1 group by x.Code,x.Name,gc.GroupId,x.Historical,x.GlobalSeller order by case when gc.GroupId is null and x.Historical=1 then 0 else 1 end,x.Name,x.Code
""";await using var cmd=new SqlCommand(sql,c);await using var r=await cmd.ExecuteReaderAsync();var groups=new List<object>();while(await r.ReadAsync())groups.Add(new{id=r.GetInt32(0),name=r.GetString(1),groupType=r.GetString(2),codes=r.GetString(3).Split('|',StringSplitOptions.RemoveEmptyEntries)});await r.NextResultAsync();var sellers=new List<object>();while(await r.ReadAsync())sellers.Add(new{code=r.GetString(0),name=r.GetString(1),groupId=r.IsDBNull(2)?(int?)null:r.GetInt32(2),historical=r.GetBoolean(3),globalSeller=r.GetString(4),users=r.GetString(5).Split('|',StringSplitOptions.RemoveEmptyEntries)});return Results.Ok(new{groups,sellers});}).RequireAuthorization(new AuthorizeAttribute{Roles="Admin"});

  app.MapPut("/api/reports/sales-tracking/groups",async(TrackingGroupsInput x,HttpContext h)=>{var uid=Uid(h);var codes=x.Groups.SelectMany(g=>g.Codes??[]).Select(v=>v.Trim()).Where(v=>v!="").ToList();if(codes.Count!=codes.Distinct(StringComparer.OrdinalIgnoreCase).Count())return Results.BadRequest(new{message="Un código solo puede pertenecer a un vendedor o a Retail."});if(x.Groups.Count(g=>g.GroupType=="Retail")>1)return Results.BadRequest(new{message="Solo puede existir un grupo Retail."});await using var c=new SqlConnection(cs);await c.OpenAsync();await using var tx=(SqlTransaction)await c.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);try{await using(var clear=new SqlCommand("delete SalesTrackingGroupCodes;update SalesTrackingGroups set Active=0,UpdatedAt=sysutcdatetime()",c,tx)){await clear.ExecuteNonQueryAsync();}foreach(var g in x.Groups.Where(g=>!string.IsNullOrWhiteSpace(g.Name))){var type=g.GroupType=="Retail"?"Retail":"Seller";int id;if(g.Id.HasValue){await using var update=new SqlCommand("update SalesTrackingGroups set Name=@name,GroupType=@type,Active=1,UpdatedAt=sysutcdatetime() where Id=@id",c,tx);update.Parameters.AddWithValue("@name",g.Name.Trim());update.Parameters.AddWithValue("@type",type);update.Parameters.AddWithValue("@id",g.Id.Value);await update.ExecuteNonQueryAsync();id=g.Id.Value;}else{await using var insert=new SqlCommand("insert SalesTrackingGroups(Name,GroupType) output inserted.Id values(@name,@type)",c,tx);insert.Parameters.AddWithValue("@name",g.Name.Trim());insert.Parameters.AddWithValue("@type",type);id=(int)(await insert.ExecuteScalarAsync())!;}foreach(var code in g.Codes??[]){await using var link=new SqlCommand("if not exists(select 1 from Sellers where Code=@code) throw 50001,'Código inválido',1;insert SalesTrackingGroupCodes(GroupId,SellerCode,UpdatedByUserId) values(@group,@code,@uid)",c,tx);link.Parameters.AddWithValue("@group",id);link.Parameters.AddWithValue("@code",code.Trim());link.Parameters.AddWithValue("@uid",uid);await link.ExecuteNonQueryAsync();}}await tx.CommitAsync();return Results.Ok(new{saved=true});}catch(Exception e){await tx.RollbackAsync();return Results.BadRequest(new{message=e.Message.Contains("Código inválido")?"Uno de los códigos ya no existe.":"No se pudo guardar la agrupación. Revisa nombres duplicados y códigos asignados."});}}).RequireAuthorization(new AuthorizeAttribute{Roles="Admin"});
 }

 static async Task SaveCommercialClosure(SqlConnection c,SqlTransaction tx,int periodId,int year,int month,DateTime cutoff,int comparison,DateOnly portfolioDate,int uid,TrackingPermissions permissions)
 {
   var report=await BuildCommercialReport(c,tx,uid,permissions,year,month,cutoff,comparison,portfolioDate,false,true,true,(periodId,cutoff,"Closed"),snapshot:true);
   using var cmd=new SqlCommand("""
       declare @rules int=(select isnull(max(Id),0) from dbo.CommercialClassificationRules);
       insert dbo.CommercialTrackingClosures(PeriodId,Version,Cutoff,ComparisonYear,PortfolioDate,RuleVersion,ActorUserId,ReportJson,PortfolioJson)
       select @period,isnull(max(Version),0)+1,@cutoff,@comparison,@portfolio,@rules,@uid,@report,
          (select ClientCode,SellerUserId from dbo.fn_CommercialPortfolio(@portfolio) for json path,include_null_values)
       from dbo.CommercialTrackingClosures with(updlock,holdlock) where PeriodId=@period
       """,c,tx);
   cmd.Parameters.AddWithValue("@period",periodId);cmd.Parameters.AddWithValue("@cutoff",cutoff);
   cmd.Parameters.AddWithValue("@comparison",comparison);cmd.Parameters.AddWithValue("@portfolio",portfolioDate.ToDateTime(TimeOnly.MinValue));
   cmd.Parameters.AddWithValue("@uid",uid);cmd.Parameters.AddWithValue("@report",JsonSerializer.Serialize(report,ClosureJson));
   await cmd.ExecuteNonQueryAsync();
 }

 static async Task<object> BuildCommercialReport(SqlConnection c,SqlTransaction? tx,int uid,TrackingPermissions permissions,int year,int month,DateTime selected,int comparison,DateOnly? portfolioDate,bool original,bool? includeAlimentos,bool? includeLimpieza,(int Id,DateTime Cutoff,string Status)? period,bool snapshot=false)
 {
   var layout=await CommercialTrackingLayout.Read(c,tx);
   var order=layout.Items.ToDictionary(x=>$"USER:{x.UserId}");
   var columns=await LoadTrackingColumns(c,uid,tx);
   var values=period is null?new():await LoadEntries(c,period.Value.Id,tx);
   var sales=await LoadGroupedSales(c,year,month,selected,comparison,portfolioDate??CommercialPortfolioEndpoints.Today(),original,layout,permissions.CanSeeAll?-1:uid,tx);
   if(permissions.CanSeeAll)
   {
       foreach(var (key,name) in new[]{("ALIMENTOS","Alimentos"),("LIMPIEZA","Limpieza"),("AUTOSERVICIOS","Autoservicios"),("OFICINA","Oficina"),("OTROS","Otros")})
           columns.Add(new($"BRAND:{key}",name,"Clasificación comercial",true,false,false));
       foreach(var code in sales.Keys.Concat(values.Keys.Where(key=>key.StartsWith("USER:")))
           .Concat(order.Where(x=>x.Value.InOthers==false).Select(x=>x.Key)).Distinct().Except(columns.Select(x=>x.Key),StringComparer.OrdinalIgnoreCase))
       {
           var label=code switch {"UNASSIGNED"=>"Sin asociación","UNCLASSIFIED"=>"Sin clasificación",_=>code};
           if(code.StartsWith("USER:") && int.TryParse(code[5..],out var historicalUser))
           {
               using var lookup=new SqlCommand("select UserName from Users where Id=@id",c,tx);
               lookup.Parameters.AddWithValue("@id",historicalUser);
               label=(string?)await lookup.ExecuteScalarAsync()??code;
           }
           columns.Add(new(code,label,"Histórico / revisión",true,true,false));
       }
   }
   else columns=columns.Where(x=>x.Mine).ToList();
   List<TrackingRow>? personalRows=snapshot?columns.Where(x=>x.Key.StartsWith("USER:"))
       .Select(x=>Row(x,values.GetValueOrDefault(x.Key),sales.GetValueOrDefault(x.Key))).ToList():null;
   if(permissions.CanSeeAll)
   {
       var hidden=columns.Where(x=>order.GetValueOrDefault(x.Key)?.InOthers==true).ToList();
       if(hidden.Count>0)
       {
           const string other="BRAND:OTROS";
           var keys=hidden.Select(x=>x.Key).Append(other).ToArray();
           var entries=keys.Select(k=>values.GetValueOrDefault(k)??Entry.Empty).ToArray();
           var amounts=keys.Select(k=>sales.GetValueOrDefault(k)??new(0,0,0)).ToArray();
           values[other]=new(entries.Sum(x=>x.Quota),entries.Sum(x=>x.Confirmed),entries.Sum(x=>x.Opportunity),entries.Sum(x=>x.NoOrders),null,"");
           sales[other]=new(amounts.Sum(x=>x.Current),amounts.Sum(x=>x.PriorCutoff),amounts.Sum(x=>x.PriorMonth));
           columns=columns.Where(x=>!hidden.Contains(x)).Select(x=>x.Key==other?x with {Issue=true,Subtitle="Agrupación de vendedores · solo lectura"}:x).ToList();
       }
       columns=columns.OrderBy(x=>x.Key.StartsWith("USER:")?0:1)
           .ThenBy(x=>order.GetValueOrDefault(x.Key)?.Position??int.MaxValue).ToList();
   }
   var rows=columns.Select(x=>Row(x,values.GetValueOrDefault(x.Key),sales.GetValueOrDefault(x.Key))).ToList();
   var food=includeAlimentos??true;var cleaning=includeLimpieza??true;
   var totals=Totals(rows.Where(r=>(food||r.Code!="BRAND:ALIMENTOS")&&(cleaning||r.Code!="BRAND:LIMPIEZA")).ToList());
   var unresolved=rows.Where(r=>r.Code is "UNASSIGNED" or "UNCLASSIFIED").ToList();
   var issues=new{unassignedCodes=unresolved.Count(r=>r.ActualToDate!=0),unassignedAmount=unresolved.Sum(r=>r.ActualToDate),codes=string.Join(", ",unresolved.Select(r=>r.Name))};
   return new{period=new{year,month,cutoffDate=selected.ToString("yyyy-MM-dd"),status=period?.Status??"Open",exists=period is not null},permissions,rows,totals,layoutVersion=layout.Version,personalRows,source="Ventas entregadas actuales e histórico neto AmountPEN, clasificadas por línea",issues,filters=new{includeAlimentos=food,includeLimpieza=cleaning}};
 }

 static TrackingRow Row(Column c,Entry? e,Sales? s){e??=Entry.Empty;s??=new(0,0,0);var projected=e.Confirmed+e.Opportunity-e.NoOrders;return new(c.Key,c.Name,c.Subtitle,e.Quota,e.Confirmed,e.Opportunity,e.NoOrders,projected,Pct(projected,e.Quota,true),s.Current,Pct(s.Current,e.Quota),s.PriorCutoff,Pct(s.Current,s.PriorCutoff,true),s.PriorMonth,Pct(e.Quota,s.PriorMonth,true),Pct(projected,s.PriorMonth,true),e.UpdatedAt,e.UpdatedBy,c.System,c.Issue,c.Mine);}
 static TrackingRow Totals(List<TrackingRow> r){decimal q=r.Sum(x=>x.Quota),c=r.Sum(x=>x.Confirmed),o=r.Sum(x=>x.Opportunity),n=r.Sum(x=>x.NoOrders),p=c+o-n,a=r.Sum(x=>x.ActualToDate),pc=r.Sum(x=>x.PriorYearToDate),pm=r.Sum(x=>x.PriorYearMonth);return new("TOTAL","TOTAL","",q,c,o,n,p,Pct(p,q,true),a,Pct(a,q),pc,Pct(a,pc,true),pm,Pct(q,pm,true),Pct(p,pm,true),null,"",true,false,false);}
 static decimal? Pct(decimal a,decimal b,bool minus=false)=>b==0?null:Math.Round((a/b-(minus?1:0))*100,2);
 static async Task<Dictionary<string,Entry>> LoadEntries(SqlConnection c,int period,SqlTransaction? tx=null)
 {
   using var cmd=new SqlCommand("""
      with entries as (
       select case upper(trim(g.Name))
         when 'RETAIL' then 'BRAND:AUTOSERVICIOS' when 'AUTOSERVICIOS' then 'BRAND:AUTOSERVICIOS'
         when 'OFICINA' then 'BRAND:OFICINA' when 'OTROS' then 'BRAND:OTROS' else e.ColumnKey end ColumnKey,
         e.Quota,e.Confirmed,e.Opportunity,e.NoOrders,e.UpdatedAt,u.UserName,e.Id,
         case when g.Id is null then 0 else 1 end Priority
       from SalesTrackingGroupEntries e join Users u on u.Id=e.UpdatedByUserId
       left join SalesTrackingGroups g on e.ColumnKey=concat('GROUP:',g.Id)
       where e.PeriodId=@p
      ), ranked as (
       select *,row_number() over(partition by ColumnKey order by Priority,UpdatedAt desc,Id desc) Position from entries
      )
      select ColumnKey,Quota,Confirmed,Opportunity,NoOrders,UpdatedAt,UserName from ranked where Position=1
      """,c,tx);
   cmd.Parameters.AddWithValue("@p",period);
   using var r=await cmd.ExecuteReaderAsync();
   var entries=new Dictionary<string,Entry>(StringComparer.OrdinalIgnoreCase);
   while(await r.ReadAsync())entries[r.GetString(0)]=new(r.GetDecimal(1),r.GetDecimal(2),r.GetDecimal(3),r.GetDecimal(4),DateTime.SpecifyKind(r.GetDateTime(5),DateTimeKind.Utc),r.GetString(6));
   return entries;
 }
 static async Task<List<Column>> LoadTrackingColumns(SqlConnection c,int uid,SqlTransaction? tx=null)
 {
  const string sql="""
select ColumnKey,Name,Subtitle,Mine from(
 select concat('USER:',u.Id) ColumnKey,u.UserName Name,isnull(string_agg(usc.SellerCode,', '),'Sin códigos asignados') Subtitle,convert(bit,case when u.Id=@uid then 1 else 0 end) Mine,0 Kind
 from Users u left join UserSellerCodes usc on usc.UserId=u.Id
 where u.Active=1 and u.Role='Seller'
 group by u.Id,u.UserName
) x order by Kind,Name
""";
  await using var cmd=new SqlCommand(sql,c,tx);cmd.Parameters.AddWithValue("@uid",uid);await using var r=await cmd.ExecuteReaderAsync();var result=new List<Column>();while(await r.ReadAsync())result.Add(new(r.GetString(0),r.GetString(1),r.GetString(2),false,false,r.GetBoolean(3)));return result;
 }
 static async Task<Dictionary<string,Sales>> LoadGroupedSales(SqlConnection c,int year,int month,DateTime cutoff,int comparison,DateOnly portfolioDate,bool original,CommercialTrackingLayout.Layout layout,int layoutOwn,SqlTransaction? tx=null)
 {
  DateTime start=new(year,month,1),cut=cutoff.Date,priorStart=new(comparison,month,1),priorCutoff=new(comparison,month,Math.Min(cutoff.Day,DateTime.DaysInMonth(comparison,month))),priorEnd=priorStart.AddMonths(1).AddDays(-1);
  var sql=$"""
with lines as (
 select display.ColumnKey,cast(m.SaleAtLocal as date) SaleDate,m.Amount
 from dbo.fn_CommercialMovements(case when @s<@ps then @s else @ps end,
      dateadd(day,1,case when @c>@pe then @c else @pe end),@portfolioDate,@original) m
 {CommercialTrackingLayout.MovementProjection}
)
select ColumnKey,sum(case when SaleDate between @s and @c then Amount else 0 end),
       sum(case when SaleDate between @ps and @pc then Amount else 0 end),
       sum(case when SaleDate between @ps and @pe then Amount else 0 end)
from lines where SaleDate between @s and @c or SaleDate between @ps and @pe group by ColumnKey
""";
  await using var cmd=new SqlCommand(sql,c,tx);cmd.Parameters.AddWithValue("@s",start.Date);cmd.Parameters.AddWithValue("@c",cut);cmd.Parameters.AddWithValue("@ps",priorStart.Date);cmd.Parameters.AddWithValue("@pc",priorCutoff);cmd.Parameters.AddWithValue("@pe",priorEnd);
  cmd.Parameters.AddWithValue("@portfolioDate",portfolioDate.ToDateTime(TimeOnly.MinValue));
  cmd.Parameters.AddWithValue("@original",original);
  CommercialTrackingLayout.Bind(cmd,layout,layoutOwn);
  await using var r=await cmd.ExecuteReaderAsync();var result=new Dictionary<string,Sales>(StringComparer.OrdinalIgnoreCase);while(await r.ReadAsync())result[r.GetString(0)]=new(r.GetDecimal(1),r.GetDecimal(2),r.GetDecimal(3));return result;
 }
 static async Task<(int Id,DateTime Cutoff,string Status)?> FindPeriod(SqlConnection c,int y,int m){await using var q=new SqlCommand("select Id,CutoffDate,Status from SalesTrackingPeriods where Year=@y and Month=@m",c);q.Parameters.AddWithValue("@y",y);q.Parameters.AddWithValue("@m",m);await using var r=await q.ExecuteReaderAsync();return await r.ReadAsync()?(r.GetInt32(0),r.GetDateTime(1),r.GetString(2)):null;}
 static async Task<(int Id,string Status)> GetPeriod(SqlConnection c,SqlTransaction tx,int y,int m,DateTime d,int u){await using var q=new SqlCommand("if not exists(select 1 from SalesTrackingPeriods with(updlock,holdlock) where Year=@y and Month=@m) insert SalesTrackingPeriods(Year,Month,CutoffDate,CreatedByUserId,UpdatedByUserId) values(@y,@m,@d,@u,@u);select Id,Status from SalesTrackingPeriods with(updlock,holdlock) where Year=@y and Month=@m",c,tx);q.Parameters.AddWithValue("@y",y);q.Parameters.AddWithValue("@m",m);q.Parameters.AddWithValue("@d",d);q.Parameters.AddWithValue("@u",u);await using var r=await q.ExecuteReaderAsync();await r.ReadAsync();return(r.GetInt32(0),r.GetString(1));}
 static async Task<Entry> LoadEntry(SqlConnection c,SqlTransaction tx,int p,string k){await using var q=new SqlCommand("select e.Quota,e.Confirmed,e.Opportunity,e.NoOrders,e.UpdatedAt,u.UserName from SalesTrackingGroupEntries e join Users u on u.Id=e.UpdatedByUserId where e.PeriodId=@p and e.ColumnKey=@k",c,tx);q.Parameters.AddWithValue("@p",p);q.Parameters.AddWithValue("@k",k);await using var r=await q.ExecuteReaderAsync();return await r.ReadAsync()?new(r.GetDecimal(0),r.GetDecimal(1),r.GetDecimal(2),r.GetDecimal(3),r.GetDateTime(4),r.GetString(5)):Entry.Empty;}
 static async Task Upsert(SqlConnection c,SqlTransaction tx,int p,string k,Entry e,int u){await using var q=new SqlCommand("if exists(select 1 from SalesTrackingGroupEntries with(updlock,holdlock) where PeriodId=@p and ColumnKey=@k) update SalesTrackingGroupEntries set Quota=@q,Confirmed=@c,Opportunity=@o,NoOrders=@n,UpdatedByUserId=@u,UpdatedAt=sysutcdatetime() where PeriodId=@p and ColumnKey=@k else insert SalesTrackingGroupEntries(PeriodId,ColumnKey,Quota,Confirmed,Opportunity,NoOrders,UpdatedByUserId) values(@p,@k,@q,@c,@o,@n,@u)",c,tx);q.Parameters.AddWithValue("@p",p);q.Parameters.AddWithValue("@k",k);q.Parameters.AddWithValue("@q",e.Quota);q.Parameters.AddWithValue("@c",e.Confirmed);q.Parameters.AddWithValue("@o",e.Opportunity);q.Parameters.AddWithValue("@n",e.NoOrders);q.Parameters.AddWithValue("@u",u);await q.ExecuteNonQueryAsync();}
 static async Task Audit(SqlConnection c,SqlTransaction tx,int p,string? k,string action,Entry? e,DateTime d,int u){await using var q=new SqlCommand("insert SalesTrackingGroupAudit(PeriodId,ColumnKey,Action,Quota,Confirmed,Opportunity,NoOrders,CutoffDate,ActorUserId) values(@p,@k,@a,@q,@c,@o,@n,@d,@u)",c,tx);q.Parameters.AddWithValue("@p",p);q.Parameters.AddWithValue("@k",(object?)k??DBNull.Value);q.Parameters.AddWithValue("@a",action);q.Parameters.AddWithValue("@q",(object?)e?.Quota??DBNull.Value);q.Parameters.AddWithValue("@c",(object?)e?.Confirmed??DBNull.Value);q.Parameters.AddWithValue("@o",(object?)e?.Opportunity??DBNull.Value);q.Parameters.AddWithValue("@n",(object?)e?.NoOrders??DBNull.Value);q.Parameters.AddWithValue("@d",d);q.Parameters.AddWithValue("@u",u);await q.ExecuteNonQueryAsync();}
 static async Task UpdateCutoff(SqlConnection c,SqlTransaction tx,int p,DateTime d,int u){await using var q=new SqlCommand("update SalesTrackingPeriods set CutoffDate=@d,UpdatedByUserId=@u,UpdatedAt=sysutcdatetime() where Id=@p",c,tx);q.Parameters.AddWithValue("@d",d);q.Parameters.AddWithValue("@u",u);q.Parameters.AddWithValue("@p",p);await q.ExecuteNonQueryAsync();}
 static async Task<bool> OwnsColumn(SqlConnection c,int uid,string key){if(key.StartsWith("USER:",StringComparison.OrdinalIgnoreCase))return int.TryParse(key[5..],out var user)&&user==uid;if(!key.StartsWith("GROUP:",StringComparison.OrdinalIgnoreCase)||!int.TryParse(key[6..],out var group))return false;await using var q=new SqlCommand("select count(*) from SalesTrackingGroupCodes gc join UserSellerCodes us on us.SellerCode=gc.SellerCode join SalesTrackingGroups g on g.Id=gc.GroupId and g.Active=1 where gc.GroupId=@g and us.UserId=@u and upper(ltrim(rtrim(g.Name))) not in('RETAIL','OFICINA')",c);q.Parameters.AddWithValue("@g",group);q.Parameters.AddWithValue("@u",uid);return (int)(await q.ExecuteScalarAsync())!>0;}
 static IResult? Validate(int y,int m,DateTime? d)=>y<2000||y>2200||m<1||m>12?Results.BadRequest(new{message="Periodo inválido."}):d.HasValue&&(d.Value.Year!=y||d.Value.Month!=m)?Results.BadRequest(new{message="La fecha de corte debe pertenecer al periodo."}):null;
 static DateTime Cutoff(int y,int m,DateTime? d){if(d.HasValue)return d.Value.Date;var now=DateTime.UtcNow.AddHours(-5).Date;return now.Year==y&&now.Month==m?now:new(y,m,DateTime.DaysInMonth(y,m));}
 static int Uid(HttpContext h)=>int.Parse(h.User.FindFirst("uid")!.Value);static TrackingPermissions Perms(HttpContext h){bool a=h.User.IsInRole("Admin"),c=h.User.IsInRole("Approver")&&((h.User.FindFirst("approval_area")?.Value??"") is "Commercial" or "Alfredo");return new(a||c,a,a||c,a||c,a);}
 record Column(string Key,string Name,string Subtitle,bool System,bool Issue,bool Mine);record Entry(decimal Quota,decimal Confirmed,decimal Opportunity,decimal NoOrders,DateTime? UpdatedAt,string UpdatedBy){public static Entry Empty=>new(0,0,0,0,null,"");}record Sales(decimal Current,decimal PriorCutoff,decimal PriorMonth);
}

public record SalesTrackingEntryInput(int Year,int Month,DateTime? CutoffDate,decimal Quota,decimal Confirmed,decimal Opportunity,decimal NoOrders);
public record SalesTrackingPeriodInput(int Year,int Month,DateTime? CutoffDate,string Status,int? ComparisonYear=null,DateOnly? PortfolioDate=null);
public record TrackingPermissions(bool CanSeeAll,bool IsAdmin,bool CanManageQuota,bool CanClose,bool CanReopen);
public record TrackingRow(string Code,string Name,string Division,decimal Quota,decimal Confirmed,decimal Opportunity,decimal NoOrders,decimal Projected,decimal? ProjectedVsQuota,decimal ActualToDate,decimal? ReachVsQuota,decimal PriorYearToDate,decimal? PriorYearDifference,decimal PriorYearMonth,decimal? QuotaVsPriorYear,decimal? ProjectedVsPriorYear,DateTime? UpdatedAt,string UpdatedBy,bool System=false,bool Issue=false,bool Mine=false);
public record TrackingGroupInput(int? Id,string Name,string GroupType,List<string>? Codes);public record TrackingGroupsInput(List<TrackingGroupInput> Groups);
