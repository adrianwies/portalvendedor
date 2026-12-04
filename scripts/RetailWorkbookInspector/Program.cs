using System.Text;
using ExcelDataReader;
Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
foreach(var path in args){Console.WriteLine($"=== {Path.GetFileName(path)} ===");using var stream=File.OpenRead(path);using var reader=ExcelReaderFactory.CreateReader(stream);do{Console.WriteLine($"-- SHEET: {reader.Name} --");var row=0;while(reader.Read()&&row++<120){var cells=new List<string>();for(var i=0;i<Math.Min(reader.FieldCount,30);i++){var value=Convert.ToString(reader.GetValue(i))?.Trim();if(!string.IsNullOrWhiteSpace(value))cells.Add($"C{i+1}={value}");}if(cells.Count>0)Console.WriteLine($"R{row}: {string.Join(" | ",cells)}");}}while(reader.NextResult());}
