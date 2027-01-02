using System;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Media;
using Ellipse = System.Windows.Shapes.Ellipse;
using VectorPath = System.Windows.Shapes.Path;

namespace StudioComposerInstaller
{
    internal static class Artwork
    {
        private static UIElement Tile(bool pack, double size)
        {
            return new Image {
                Width = size, Height = size,
                VerticalAlignment = VerticalAlignment.Center,
                Source = ProductIcons.Create(pack)
            };
        }

        public static UIElement TitleMark() { return Tile(false, 22); }
        public static UIElement ExtensionTile() { return Tile(false, 46); }
        public static UIElement PackTile() { return Tile(true, 46); }

        public static Ellipse Dot(string color)
        {
            Ellipse dot = new Ellipse();
            dot.Width = 6;
            dot.Height = 6;
            dot.Fill = Theme.Brush(color);
            return dot;
        }

        public static VectorPath Line(string geometry, string color, double thickness)
        {
            VectorPath path = new VectorPath();
            path.Data = Geometry.Parse(geometry);
            path.Stroke = Theme.Brush(color);
            path.StrokeThickness = thickness;
            path.StrokeLineJoin = PenLineJoin.Round;
            path.SnapsToDevicePixels = false;
            return path;
        }

    }

    internal static class Theme
    {
        public static readonly FontFamily Font = new FontFamily("Segoe UI");
        private static readonly ResourceDictionary Styles = (ResourceDictionary)Application.LoadComponent(
            new Uri("/StudioComposerInstaller;component/Theme.xaml", UriKind.Relative));

        public static Style GetStyle(string key)
        {
            return (Style)Styles[key];
        }

        public static SolidColorBrush Brush(string color)
        {
            SolidColorBrush brush = new SolidColorBrush((Color)ColorConverter.ConvertFromString(color));
            brush.Freeze();
            return brush;
        }

        public static TextBlock Text(string text, double size, string color)
        {
            TextBlock block = new TextBlock();
            block.Text = text;
            block.FontSize = size;
            block.Foreground = Brush(color);
            return block;
        }

        public static TextBlock Paragraph(string text)
        {
            TextBlock block = Text(text, 12.5, "#B8B8B8");
            block.TextWrapping = TextWrapping.Wrap;
            block.LineHeight = 18;
            return block;
        }

        public static Button Pill(string text, string style, string automationId)
        {
            Button button = new Button();
            button.Style = GetStyle(style);
            button.Content = text;
            AutomationProperties.SetAutomationId(button, automationId);
            return button;
        }

        public static RowDefinition FixedRow(double height)
        {
            RowDefinition row = new RowDefinition();
            row.Height = new GridLength(height);
            return row;
        }

        public static RowDefinition StarRow()
        {
            return new RowDefinition();
        }

        public static RowDefinition AutoRow()
        {
            RowDefinition row = new RowDefinition();
            row.Height = GridLength.Auto;
            return row;
        }

        public static ColumnDefinition StarColumn()
        {
            return new ColumnDefinition();
        }

        public static ColumnDefinition AutoColumn()
        {
            ColumnDefinition column = new ColumnDefinition();
            column.Width = GridLength.Auto;
            return column;
        }

        /// <summary>
        /// Places a popup below its target with right edges aligned, or above when there is no room.
        /// The callback works in device pixels, so margins are scaled to match.
        /// </summary>
        public static CustomPopupPlacementCallback AlignRight(Visual target, double shadowMargin, double gap)
        {
            return delegate(Size popup, Size anchor, Point offset)
            {
                double scale = VisualTreeHelper.GetDpi(target).DpiScaleX;
                double x = anchor.Width - popup.Width + shadowMargin * scale;
                double inset = (shadowMargin - gap) * scale;
                return new CustomPopupPlacement[]
                {
                    new CustomPopupPlacement(new Point(x, anchor.Height - inset), PopupPrimaryAxis.Horizontal),
                    new CustomPopupPlacement(new Point(x, inset - popup.Height), PopupPrimaryAxis.Horizontal)
                };
            };
        }

        /// <summary>Replaces the light system menu on text fields.</summary>
        public static ContextMenu EditMenu()
        {
            ContextMenu menu = new ContextMenu();
            menu.Style = GetStyle("Menu");
            foreach (RoutedUICommand command in new RoutedUICommand[] { ApplicationCommands.Cut, ApplicationCommands.Copy, ApplicationCommands.Paste })
            {
                MenuItem item = new MenuItem();
                item.Style = GetStyle("MenuItem");
                item.Header = command.Text;
                item.Command = command;
                menu.Items.Add(item);
            }
            return menu;
        }
    }
}
