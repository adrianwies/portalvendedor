using System.Text.Json;
using Microsoft.Data.SqlClient;

public sealed record ProvinceDelivery(string Agency, string AgencyAddress, string? AgencyContact);

public sealed record OrderTerms(
    string Condition = "Sale", DateOnly? ReturnDate = null,
    string? ReturnNotes = null, ProvinceDelivery? ProvinceDelivery = null)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public string? Validate()
    {
        if (Condition is not ("Sale" or "SampleNoReturn" or "SampleReturn"))
            return "Selecciona una condición de venta válida.";
        if (Condition == "SampleReturn" && ReturnDate is null)
            return "Indica la fecha estimada de devolución.";
        if (ReturnNotes?.Length > 500) return "Las observaciones de devolución admiten hasta 500 caracteres.";
        if (ProvinceDelivery is not { } p) return null;
        return new[] { p.Agency, p.AgencyAddress, p.AgencyContact }
            .Any(s => string.IsNullOrWhiteSpace(s) || s.Trim().Length > 250)
            ? "Completa el nombre, la dirección y el contacto de la agencia (hasta 250 caracteres por campo)."
            : null;
    }

    public void Bind(SqlCommand command)
    {
        var normalized = this with {
            ReturnDate = Condition == "SampleReturn" ? ReturnDate : null,
            ReturnNotes = Condition == "SampleReturn" ? ReturnNotes?.Trim() : null,
            ProvinceDelivery = ProvinceDelivery is { } p
                ? new(p.Agency.Trim(), p.AgencyAddress.Trim(), p.AgencyContact?.Trim())
                : null
        };
        command.Parameters.AddWithValue("@saleCondition", Condition);
        command.Parameters.AddWithValue("@orderTerms", JsonSerializer.Serialize(normalized, Json));
    }

    public static OrderTerms Read(SqlDataReader reader, int ordinal) =>
        reader.IsDBNull(ordinal) ? new() : JsonSerializer.Deserialize<OrderTerms>(reader.GetString(ordinal), Json) ?? new();
}
