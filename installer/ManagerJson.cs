#if NETFRAMEWORK
using System.Web.Script.Serialization;
#else
using System.Collections.Generic;
using System.Text.Json;
using System.Linq;
#endif

namespace StudioComposerInstaller;

internal static class ManagerJson
{
#if NETFRAMEWORK
    public static string Serialize(object value) => new JavaScriptSerializer().Serialize(value);
    public static T Deserialize<T>(string json) => new JavaScriptSerializer().Deserialize<T>(json);
    public static object Parse(string json) =>
        new JavaScriptSerializer { MaxJsonLength = 32 * 1024 * 1024 }.DeserializeObject(json);
#else
    public static string Serialize(object value) => JsonSerializer.Serialize(value);
    public static T Deserialize<T>(string json) => JsonSerializer.Deserialize<T>(json);
    public static object Parse(string json)
    {
        using var document = JsonDocument.Parse(json);
        return ConvertNode(document.RootElement);
    }

    private static object ConvertNode(JsonElement node) => node.ValueKind switch
    {
        JsonValueKind.Array => node.EnumerateArray().Select(ConvertNode).ToArray(),
        JsonValueKind.Object => node.EnumerateObject().ToDictionary(p => p.Name, p => ConvertNode(p.Value)),
        JsonValueKind.String => node.GetString(),
        JsonValueKind.Null => null,
        _ => node.Clone()
    };
#endif
}
