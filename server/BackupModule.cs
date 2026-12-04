using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.Data.SqlClient;

namespace UniversityDemo.Backups;

public sealed class BackupOptions
{
    public bool Enabled { get; set; }
    public bool AutomaticEnabled { get; set; }
    public string AllowedDatabase { get; set; } = "Airy";
    public string StoragePath { get; set; } = "";
    public string SecondaryStoragePath { get; set; } = "";
    public string FullBackupTime { get; set; } = "02:00";
    public int DifferentialIntervalHours { get; set; } = 6;
    public int TransactionLogIntervalMinutes { get; set; } = 30;
    public int RetentionDays { get; set; } = 30;
    public int MinimumFreeSpaceGB { get; set; } = 10;
    public string TimeZone { get; set; } = "America/Lima";
    public bool VerifyAfterBackup { get; set; } = true;
    public bool PreventiveBackupBeforeRestore { get; set; } = true;
    public bool AllowRestore { get; set; }
}

public sealed record BackupRequest(string Type);
public sealed record RestoreRequest(DateTimeOffset RestorePoint, string Confirmation, string Password);

public sealed class BackupControl
{
    public BackupControl(BackupOptions options, IWebHostEnvironment environment, string connectionString)
    {
        Options = options;
        IsProduction = environment.IsProduction();
        DatabaseName = new SqlConnectionStringBuilder(connectionString).InitialCatalog;
        ConnectionString = connectionString;
    }
    public BackupOptions Options { get; }
    public bool IsProduction { get; }
    public bool Operational => IsProduction && Options.Enabled;
    public string DisabledMessage => "Los respaldos están deshabilitados en el entorno de desarrollo y se habilitarán durante la instalación en el servidor";
    public string DatabaseName { get; }
    public string ConnectionString { get; }

    public void ValidateConfiguration()
    {
        if (!Operational) return;
        if (string.IsNullOrWhiteSpace(Options.AllowedDatabase) ||
            !string.Equals(DatabaseName, Options.AllowedDatabase, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("La conexión de Airy no coincide con Backup:AllowedDatabase.");
        if (DatabaseName.Equals("MGSA", StringComparison.OrdinalIgnoreCase) ||
            DatabaseName.Equals("LCGROUP", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("La base externa MGSA/LCGROUP nunca puede ser administrada por este módulo.");
        if (!Path.IsPathFullyQualified(Options.StoragePath))
            throw new InvalidOperationException("Backup:StoragePath debe ser una ruta absoluta fuera de IIS.");
        if (Options.RetentionDays < 7 || Options.MinimumFreeSpaceGB < 1 ||
            Options.DifferentialIntervalHours is < 1 or > 24 ||
            Options.TransactionLogIntervalMinutes is < 10 or > 1440)
            throw new InvalidOperationException("La política de respaldos no es segura.");
    }

    public string ControlPath(string child)
    {
        ValidateConfiguration();
        var root = Path.GetFullPath(Options.StoragePath);
        var full = Path.GetFullPath(Path.Combine(root, child));
        if (!full.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Ruta de respaldo no válida.");
        return full;
    }
}

public static class BackupModule
{
    public static IServiceCollection AddBackupModule(this IServiceCollection services, IConfiguration configuration, IWebHostEnvironment environment, string cs)
    {
        var options = configuration.GetSection("Backup").Get<BackupOptions>() ?? new BackupOptions();
        var control = new BackupControl(options, environment, cs);
        control.ValidateConfiguration();
        services.AddSingleton(control);
        return services;
    }

    public static IApplicationBuilder UseBackupMaintenanceMode(this IApplicationBuilder app) => app.Use(async (context, next) =>
    {
        var control = context.RequestServices.GetRequiredService<BackupControl>();
        if (control.Operational && context.Request.Method is "POST" or "PUT" or "PATCH" or "DELETE")
        {
            var flag = control.ControlPath(Path.Combine("Control", "maintenance.lock"));
            if (File.Exists(flag) && !context.Request.Path.StartsWithSegments("/api/backups"))
            {
                context.Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
                await context.Response.WriteAsJsonAsync(new { message = "Airy está en mantenimiento. Intenta nuevamente en unos minutos." });
                return;
            }
        }
        await next();
    });

    public static IEndpointRouteBuilder MapBackupEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var group = endpoints.MapGroup("/api/backups").RequireAuthorization(new AuthorizeAttribute { Roles = "Admin" });
        group.MapGet("/status", GetStatus);
        group.MapGet("/history", GetHistory);
        group.MapPost("/requests", CreateBackupRequest);
        group.MapPost("/restore-requests", CreateRestoreRequest);
        group.MapGet("/{id}/download", Download);
        return endpoints;
    }

    static IResult GetStatus(BackupControl control)
    {
        if (!control.Operational) return Results.Ok(new { enabled = false, automaticEnabled = false, environment = control.IsProduction ? "Production" : "Development", message = control.DisabledMessage, configuration = PublicConfiguration(control.Options), backups = Array.Empty<object>() });
        var manifests = ReadManifests(control);
        var last = manifests.Where(x => x.Status == "Succeeded").OrderByDescending(x => x.CompletedAt).FirstOrDefault();
        var drive = new DriveInfo(Path.GetPathRoot(Path.GetFullPath(control.Options.StoragePath))!);
        return Results.Ok(new { enabled = true, automaticEnabled = control.Options.AutomaticEnabled, environment = "Production", serviceStatus = File.Exists(control.ControlPath(Path.Combine("Control", "worker.heartbeat"))) ? "Configurado" : "Pendiente de verificar", lastSuccessfulAt = last?.CompletedAt, lastRecoveryPoint = manifests.Where(x => x.Status == "Succeeded").MaxBy(x => x.CompletedAt)?.CompletedAt, backupCount = manifests.Count, usedBytes = manifests.Sum(x => x.SizeBytes), freeBytes = drive.AvailableFreeSpace, configuration = PublicConfiguration(control.Options) });
    }

    static IResult GetHistory(BackupControl control)
    {
        if (!control.Operational) return Results.Ok(Array.Empty<object>());
        return Results.Ok(ReadManifests(control).OrderByDescending(x => x.StartedAt).Take(200));
    }

    static async Task<IResult> CreateBackupRequest(BackupRequest input, HttpContext context, BackupControl control)
    {
        if (!control.Operational) return Results.Conflict(new { message = control.DisabledMessage });
        var type = input.Type?.Trim().ToUpperInvariant();
        if (type is not ("FULL" or "DIFFERENTIAL" or "LOG")) return Results.BadRequest(new { message = "Tipo de respaldo inválido." });
        var pending = control.ControlPath(Path.Combine("Requests", "Pending"));
        Directory.CreateDirectory(pending);
        if (Directory.EnumerateFiles(pending, "*.json").Any()) return Results.Conflict(new { message = "Ya existe una operación pendiente." });
        var request = new { id = Guid.NewGuid().ToString("N"), operation = "Backup", type, requestedAt = DateTimeOffset.UtcNow, requestedByUserId = context.User.FindFirst("uid")?.Value, requestedBy = context.User.Identity?.Name };
        var path = Path.Combine(pending, $"{request.id}.json");
        await AtomicJson(path, request);
        return Results.Accepted($"/api/backups/requests/{request.id}", request);
    }

    static async Task<IResult> CreateRestoreRequest(RestoreRequest input, HttpContext context, BackupControl control)
    {
        if (!control.Operational) return Results.Conflict(new { message = control.DisabledMessage });
        if (!control.Options.AllowRestore) return Results.Conflict(new { message = "La restauración permanece deshabilitada hasta su activación y validación explícita en producción." });
        if (!string.Equals(input.Confirmation?.Trim(), "RESTAURAR AIRY", StringComparison.Ordinal)) return Results.BadRequest(new { message = "Confirmación inválida." });
        if (string.IsNullOrWhiteSpace(input.Password)) return Results.BadRequest(new { message = "Debes volver a autenticarte." });
        await using (var connection = new SqlConnection(control.ConnectionString))
        {
            await connection.OpenAsync();
            await using var command = new SqlCommand("select PasswordHash from Users where Id=@id and Active=1 and Role='Admin'", connection);
            command.Parameters.AddWithValue("@id", int.Parse(context.User.FindFirst("uid")!.Value));
            var hash = await command.ExecuteScalarAsync() as string;
            if (hash is null || !global::Passwords.Verify(input.Password, hash)) return Results.Unauthorized();
        }
        var pending = control.ControlPath(Path.Combine("Requests", "Pending"));
        Directory.CreateDirectory(pending);
        if (Directory.EnumerateFiles(pending, "*.json").Any()) return Results.Conflict(new { message = "Ya existe una operación pendiente." });
        var request = new { id = Guid.NewGuid().ToString("N"), operation = "Restore", restorePoint = input.RestorePoint.ToUniversalTime(), requestedAt = DateTimeOffset.UtcNow, requestedByUserId = context.User.FindFirst("uid")?.Value, requestedBy = context.User.Identity?.Name };
        await AtomicJson(Path.Combine(pending, $"{request.id}.json"), request);
        return Results.Accepted($"/api/backups/restore-requests/{request.id}", request);
    }

    static IResult Download(string id, BackupControl control)
    {
        if (!control.Operational || id.Length != 32 || id.Any(c => !Uri.IsHexDigit(c))) return Results.NotFound();
        var item = ReadManifests(control).SingleOrDefault(x => x.Id.Equals(id, StringComparison.OrdinalIgnoreCase));
        if (item is null || item.Status != "Succeeded") return Results.NotFound();
        var path = control.ControlPath(item.RelativePath);
        return File.Exists(path) ? Results.File(path, "application/octet-stream", Path.GetFileName(path), enableRangeProcessing: true) : Results.NotFound();
    }

    static object PublicConfiguration(BackupOptions x) => new { x.FullBackupTime, x.DifferentialIntervalHours, x.TransactionLogIntervalMinutes, x.RetentionDays, x.MinimumFreeSpaceGB, x.TimeZone, x.VerifyAfterBackup, x.AllowRestore };
    static List<BackupManifest> ReadManifests(BackupControl control)
    {
        var dir = control.ControlPath("Manifests");
        if (!Directory.Exists(dir)) return [];
        var result = new List<BackupManifest>();
        foreach (var file in Directory.EnumerateFiles(dir, "*.json", SearchOption.AllDirectories)) try { var x = JsonSerializer.Deserialize<BackupManifest>(File.ReadAllText(file), Json); if (x is not null) result.Add(x); } catch { }
        return result;
    }
    static async Task AtomicJson(string path, object value) { var temp = path + ".tmp"; await File.WriteAllTextAsync(temp, JsonSerializer.Serialize(value, Json)); File.Move(temp, path, true); }
    static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { WriteIndented = true };
}

public sealed class BackupManifest
{
    public string Id { get; set; } = "";
    public string Type { get; set; } = "";
    public string Status { get; set; } = "";
    public string Origin { get; set; } = "";
    public string RelativePath { get; set; } = "";
    public long SizeBytes { get; set; }
    public int DurationSeconds { get; set; }
    public DateTimeOffset StartedAt { get; set; }
    public DateTimeOffset? CompletedAt { get; set; }
    public string Sha256 { get; set; } = "";
    public string Error { get; set; } = "";
}
