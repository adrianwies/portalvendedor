using Microsoft.Data.SqlClient;

namespace UniversityDemo.Documents;

public sealed class DocumentStorageOptions
{
    public string RootPath { get; set; } = @"C:\LCGroup\Data\Documents";
}

public interface IOrderInvoiceStorage
{
    Task<(long Id,int Version)> SaveAsync(SqlConnection connection,SqlTransaction transaction,int orderId,string invoiceNumber,string fileName,byte[] pdfData,string hash,int userId,CancellationToken cancellationToken=default);
}

public interface IOrderDeliveryEvidenceStorage
{
    Task<long> SaveAsync(SqlConnection connection,SqlTransaction transaction,int orderId,string fileName,string contentType,byte[] imageData,string hash,int userId,CancellationToken cancellationToken=default);
}

public sealed class PrivateDocumentStore
{
    readonly string root;
    public PrivateDocumentStore(DocumentStorageOptions options)
    {
        root=Path.GetFullPath(options.RootPath);
        Directory.CreateDirectory(root);
    }

    public async Task<string> WriteAsync(string category,int orderId,string extension,byte[] data,CancellationToken cancellationToken)
    {
        var relative=Path.Combine(category,DateTime.UtcNow.ToString("yyyy"),orderId.ToString(),$"{Guid.NewGuid():N}{extension.ToLowerInvariant()}");
        var target=Resolve(relative);Directory.CreateDirectory(Path.GetDirectoryName(target)!);
        var temporary=target+".uploading";
        try
        {
            await File.WriteAllBytesAsync(temporary,data,cancellationToken);
            File.Move(temporary,target,false);
            return relative.Replace(Path.DirectorySeparatorChar,'/');
        }
        finally { if(File.Exists(temporary))File.Delete(temporary); }
    }

    public string Resolve(string relativePath)
    {
        if(string.IsNullOrWhiteSpace(relativePath)||Path.IsPathRooted(relativePath))throw new InvalidOperationException("Ruta privada inválida.");
        var full=Path.GetFullPath(Path.Combine(root,relativePath.Replace('/',Path.DirectorySeparatorChar)));
        var prefix=root.TrimEnd(Path.DirectorySeparatorChar)+Path.DirectorySeparatorChar;
        if(!full.StartsWith(prefix,StringComparison.OrdinalIgnoreCase))throw new InvalidOperationException("La ruta sale del almacén privado.");
        return full;
    }

    public void DeleteIfExists(string relativePath)
    {
        try { var path=Resolve(relativePath);if(File.Exists(path))File.Delete(path); } catch { }
    }
}

public sealed class FileOrderInvoiceStorage(PrivateDocumentStore files) : IOrderInvoiceStorage
{
    public async Task<(long Id,int Version)> SaveAsync(SqlConnection connection,SqlTransaction transaction,int orderId,string invoiceNumber,string fileName,byte[] pdfData,string hash,int userId,CancellationToken cancellationToken=default)
    {
        var storagePath=await files.WriteAsync("invoices",orderId,".pdf",pdfData,cancellationToken);
        try
        {
            const string sql="""declare @version int=(select isnull(max(Version),0)+1 from OrderInvoices where OrderId=@id);insert OrderInvoices(OrderId,Version,InvoiceNumber,FileName,ContentType,FileLength,FileHash,PdfData,StoragePath,UploadedByUserId) output inserted.Id,inserted.Version values(@id,@version,@invoice,@file,'application/pdf',@length,@hash,null,@path,@uid)""";
            await using var command=new SqlCommand(sql,connection,transaction);
            command.Parameters.AddWithValue("@id",orderId);command.Parameters.AddWithValue("@invoice",invoiceNumber);command.Parameters.AddWithValue("@file",Path.GetFileName(fileName));command.Parameters.AddWithValue("@length",pdfData.LongLength);command.Parameters.AddWithValue("@hash",hash);command.Parameters.AddWithValue("@path",storagePath);command.Parameters.AddWithValue("@uid",userId);
            await using var reader=await command.ExecuteReaderAsync(cancellationToken);await reader.ReadAsync(cancellationToken);return(reader.GetInt64(0),reader.GetInt32(1));
        }
        catch { files.DeleteIfExists(storagePath);throw; }
    }
}

public sealed class FileOrderDeliveryEvidenceStorage(PrivateDocumentStore files) : IOrderDeliveryEvidenceStorage
{
    public async Task<long> SaveAsync(SqlConnection connection,SqlTransaction transaction,int orderId,string fileName,string contentType,byte[] imageData,string hash,int userId,CancellationToken cancellationToken=default)
    {
        var extension=contentType switch{"image/jpeg"=>".jpg","image/png"=>".png","image/webp"=>".webp",_=>throw new InvalidOperationException("Tipo de evidencia inválido.")};
        var storagePath=await files.WriteAsync("evidence",orderId,extension,imageData,cancellationToken);
        try
        {
            const string sql="""insert OrderDeliveryEvidence(OrderId,FileName,ContentType,FileLength,FileHash,ImageData,StoragePath,UploadedByUserId) output inserted.Id values(@id,@file,@content,@length,@hash,null,@path,@uid)""";
            await using var command=new SqlCommand(sql,connection,transaction);
            command.Parameters.AddWithValue("@id",orderId);command.Parameters.AddWithValue("@file",Path.GetFileName(fileName));command.Parameters.AddWithValue("@content",contentType);command.Parameters.AddWithValue("@length",imageData.LongLength);command.Parameters.AddWithValue("@hash",hash);command.Parameters.AddWithValue("@path",storagePath);command.Parameters.AddWithValue("@uid",userId);
            return Convert.ToInt64(await command.ExecuteScalarAsync(cancellationToken));
        }
        catch { files.DeleteIfExists(storagePath);throw; }
    }
}
