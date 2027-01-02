// Recovered from the Studio Composer SC_ThumbGen.exe assembly for source builds.
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;

public class SC_ThumbGen
{
    public struct SIZE
    {
        public int cx;

        public int cy;

        public SIZE(int cx, int cy)
        {
            this.cx = cx;
            this.cy = cy;
        }
    }

    [ComImport]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    [Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b")]
    public interface IShellItemImageFactory
    {
        [PreserveSig]
        int GetImage([In][MarshalAs(UnmanagedType.Struct)] SIZE size, [In] int flags, out IntPtr phbm);
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    public static extern int SHCreateItemFromParsingName([In][MarshalAs(UnmanagedType.LPWStr)] string pszPath, [In] IntPtr pbc, [In][MarshalAs(UnmanagedType.LPStruct)] Guid riid, [MarshalAs(UnmanagedType.Interface)] out IShellItemImageFactory ppv);

    [DllImport("gdi32.dll")]
    public static extern bool DeleteObject(IntPtr hObject);

    [STAThread]
    public static int Main(string[] args)
    {
        if (args.Length < 2)
        {
            return 1;
        }
        string pszPath = args[0];
        string outputPath = args[1];
        int width = ((args.Length >= 3) ? int.Parse(args[2]) : 320);
        int height = ((args.Length >= 4) ? int.Parse(args[3]) : 180);
        try
        {
            IShellItemImageFactory ppv;
            if (SHCreateItemFromParsingName(riid: new Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), pszPath: pszPath, pbc: IntPtr.Zero, ppv: out ppv) != 0 || ppv == null)
            {
                return 2;
            }
            IntPtr phbm;
            if (ppv.GetImage(new SIZE(width, height), 0, out phbm) != 0 || phbm == IntPtr.Zero)
            {
                return 3;
            }
            try
            {
                using (Bitmap bitmap = Image.FromHbitmap(phbm))
                {
                    string directoryName = Path.GetDirectoryName(outputPath);
                    if (!string.IsNullOrEmpty(directoryName) && !Directory.Exists(directoryName))
                    {
                        Directory.CreateDirectory(directoryName);
                    }
                    bitmap.Save(outputPath, ImageFormat.Png);
                }
            }
            finally
            {
                DeleteObject(phbm);
            }
            return 0;
        }
        catch
        {
            return 4;
        }
    }
}
