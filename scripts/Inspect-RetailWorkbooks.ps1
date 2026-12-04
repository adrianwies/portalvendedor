[CmdletBinding()]param([Parameter(Mandatory=$true)][string[]]$Paths)
$ErrorActionPreference='Stop';Add-Type -AssemblyName System.IO.Compression.FileSystem
function Read-Workbook([string]$path){
 $zip=[IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $path).Path)
 try{
  $nsUri='http://schemas.openxmlformats.org/spreadsheetml/2006/main';$relUri='http://schemas.openxmlformats.org/package/2006/relationships';$docRelUri='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  $shared=@();$entry=$zip.GetEntry('xl/sharedStrings.xml');if($entry){$reader=[IO.StreamReader]::new($entry.Open());[xml]$xml=$reader.ReadToEnd();$reader.Dispose();$ns=[Xml.XmlNamespaceManager]::new($xml.NameTable);$ns.AddNamespace('x',$nsUri);foreach($item in $xml.SelectNodes('//x:si',$ns)){$shared+=(($item.SelectNodes('.//x:t',$ns)|ForEach-Object{$_.InnerText})-join'')}}
  $reader=[IO.StreamReader]::new($zip.GetEntry('xl/workbook.xml').Open());[xml]$wb=$reader.ReadToEnd();$reader.Dispose();$reader=[IO.StreamReader]::new($zip.GetEntry('xl/_rels/workbook.xml.rels').Open());[xml]$rels=$reader.ReadToEnd();$reader.Dispose();$targets=@{};foreach($r in $rels.Relationships.Relationship){$targets[$r.Id]=[string]$r.Target}
  $result=@();foreach($sheet in $wb.workbook.sheets.sheet){$target=$targets[[string]$sheet.'r:id'];if(-not$target){$target=$targets[[string]$sheet.GetAttribute('id',$docRelUri)]};$target=$target.TrimStart('/');if(-not$target.StartsWith('xl/')){$target='xl/'+$target};$sheetEntry=$zip.GetEntry($target);if(-not$sheetEntry){continue};$reader=[IO.StreamReader]::new($sheetEntry.Open());[xml]$doc=$reader.ReadToEnd();$reader.Dispose();$ns=[Xml.XmlNamespaceManager]::new($doc.NameTable);$ns.AddNamespace('x',$nsUri);$rows=@();foreach($row in $doc.SelectNodes('//x:sheetData/x:row',$ns)|Select-Object -First 60){$values=@();foreach($cell in $row.SelectNodes('x:c',$ns)){$ref=$cell.GetAttribute('r');$node=$cell.SelectSingleNode('x:v',$ns);$inline=$cell.SelectSingleNode('x:is/x:t',$ns);$value=if($inline){$inline.InnerText}elseif($null-eq$node){''}elseif($cell.GetAttribute('t')-eq's'){$shared[[int]$node.InnerText]}else{$node.InnerText};if($value){$values+="$ref=$value"}};if($values.Count){$rows+="R$($row.r): "+($values-join' | ')}};$result+=[pscustomobject]@{Sheet=[string]$sheet.name;Rows=$rows}}
  [pscustomobject]@{File=[IO.Path]::GetFileName($path);Sheets=$result}
 }finally{$zip.Dispose()}
}
$all=foreach($path in $Paths){Read-Workbook $path};$all|ConvertTo-Json -Depth 6
