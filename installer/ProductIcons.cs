using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace StudioComposerInstaller
{
    // A shared 100-unit drawing for Windows icon resources and the live WPF tiles.
    public static class ProductIcons
    {
        private static Color Ink(string hex) { return (Color)ColorConverter.ConvertFromString(hex); }

        private static void Shape(DrawingContext dc, string color, string path)
        {
            dc.DrawGeometry(new SolidColorBrush(Ink(color)), null, Geometry.Parse(path));
        }

        public static DrawingImage Create(bool pack)
        {
            DrawingGroup drawing = new DrawingGroup();
            using (DrawingContext dc = drawing.Open())
            {
                var background = new LinearGradientBrush(Ink("#222327"), Ink("#101114"), 90);
                var edge = new LinearGradientBrush(Ink("#303135"), Ink("#222327"), 90);
                dc.DrawRoundedRectangle(background, new Pen(edge, 1.6), new Rect(.8, .8, 98.4, 98.4), 20, 20);
                if (pack)
                {
                    // Floating media tile, open flaps and two shaded faces.
                    Shape(dc, "#ACAFB6", "M21,47 L48,60 V83 L23,70 Q21,69 21,66 Z");
                    Shape(dc, "#7C8089", "M79,47 L52,60 V83 L77,70 Q79,69 79,66 Z");
                    Shape(dc, "#D5D7DC", "M20,40 L46,53 L39,61 L12,48 Z M80,40 L54,53 L61,61 L88,48 Z");
                    Shape(dc, "#ECEDEF", "M22,30 L48,17 Q50,16 52,17 L78,30 Q81,32 78,34 L52,47 Q50,48 48,47 L22,34 Q19,32 22,30 Z");
                    Shape(dc, "#242529", "M44,25 L60,32 L44,39 Z");
                }
                else
                {
                    // Custom Sc outlines avoid font substitution in Windows and CI.
                    // Lift the shared baseline slightly to balance the shorter lowercase c.
                    dc.PushTransform(new TranslateTransform(0, -2.5));
                    Shape(dc, "#D6D7DB",
                        "M49,27 V38 C44,35 39,34 34,34 C29,34 26,36 26,39 " +
                        "C26,42 29,43 36,46 C46,50 51,54 51,62 " +
                        "C51,72 43,78 31,78 C24,78 18,76.5 14,74 V62 " +
                        "C19,66 25,68 31,68 C36,68 39,66 39,63 " +
                        "C39,60 36,58 29,55 C19,51 14,47 14,39 " +
                        "C14,30 22,24 34,24 C40,24 45,25 49,27 Z " +
                        "M86,38 V49 C83,47 80,46 76,46 C69,46 65,50 65,57 " +
                        "C65,64 69,68 76,68 C80,68 83,67 86,65 V75 " +
                        "C83,77 79,78 74,78 C61,78 53.5,70 53.5,57 " +
                        "C53.5,44 62,36 75,36 C80,36 83,36.5 86,38 Z");
                    dc.Pop();
                }
            }
            var image = new DrawingImage(drawing);
            image.Freeze();
            return image;
        }

        public static BitmapSource Render(int size, bool pack)
        {
            var visual = new DrawingVisual();
            using (var dc = visual.RenderOpen())
                dc.DrawImage(Create(pack), new Rect(0, 0, size, size));
            var bitmap = new RenderTargetBitmap(size, size, 96, 96, PixelFormats.Pbgra32);
            bitmap.Render(visual);
            return bitmap;
        }
    }
}
