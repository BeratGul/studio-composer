// Clipboard contract used by client/clipboardImage.js.
// Keep the original PNG representation for apps that support transparency.
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Windows.Forms;

internal static class ClipboardImage
{
    private static MemoryStream EncodePng(Image image)
    {
        var stream = new MemoryStream();
        image.Save(stream, ImageFormat.Png);
        stream.Position = 0;
        return stream;
    }

    private static Bitmap ReadPng(Stream png)
    {
        if (png.CanSeek) png.Position = 0;
        using (var image = Image.FromStream(png, false, true))
            return new Bitmap(image);
    }

    private static Image ReadClipboardImage()
    {
        var data = Clipboard.GetDataObject();
        if (data != null && data.GetDataPresent("PNG", false))
        {
            using (var png = data.GetData("PNG", false) as Stream)
            {
                if (png != null)
                {
                    try { return ReadPng(png); }
                    catch (ArgumentException) { /* Try the standard bitmap representation. */ }
                }
            }
        }
        return Clipboard.GetImage();
    }

    private static void Copy(string file)
    {
        using (var image = Image.FromFile(file))
        using (var png = EncodePng(image))
        {
            var data = new DataObject();
            data.SetData("PNG", false, png);
            data.SetImage(image);
            Clipboard.SetDataObject(data, true, 5, 50);
        }
    }

    private static int Paste(string file)
    {
        using (var image = ReadClipboardImage())
        {
            if (image == null)
            {
                Console.Error.WriteLine("No image data found on the clipboard.");
                return 2;
            }
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            using (var png = EncodePng(image))
            using (var output = new FileStream(file, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                png.CopyTo(output);
        }
        return 0;
    }

    // Exercise conversion in memory. The test never reads or writes the system clipboard.
    private static int TestPng()
    {
        using (var source = new Bitmap(3, 2))
        {
            var pixel = Color.FromArgb(128, 255, 0, 0);
            source.SetPixel(2, 1, pixel);
            using (var stream = EncodePng(source))
            using (var result = ReadPng(stream))
            {
                return result.Width == 3 && result.Height == 2 &&
                    result.GetPixel(2, 1).ToArgb() == pixel.ToArgb() ? 0 : 1;
            }
        }
    }

    [STAThread]
    private static int Main(string[] args)
    {
        try
        {
            if (args.Length == 1 && args[0] == "--selftest") return TestPng();
            if (args.Length != 2 || string.IsNullOrWhiteSpace(args[1])) return 1;
            var file = Path.GetFullPath(args[1]);
            if (args[0] == "paste") return Paste(file);
            if (args[0] != "copy") return 1;
            Copy(file);
            return 0;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error.Message);
            return 1;
        }
    }
}
