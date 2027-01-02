using System;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media.Animation;
using System.Windows.Threading;
using Ellipse = System.Windows.Shapes.Ellipse;
using VectorPath = System.Windows.Shapes.Path;

namespace StudioComposerInstaller
{
    internal sealed partial class MainWindow
    {
        private void ShowBanner(BannerKind kind, string text)
        {
            string accent = kind == BannerKind.Success ? "#2EA043" : kind == BannerKind.Error ? "#E5534B" : "#888888";
            banner.Background = Theme.Brush(kind == BannerKind.Success ? "#1A241C" : kind == BannerKind.Error ? "#2A1C1B" : "#262626");
            banner.BorderBrush = Theme.Brush(kind == BannerKind.Success ? "#2A4530" : kind == BannerKind.Error ? "#58302D" : "#3A3A3A");

            Ellipse dot = Artwork.Dot(accent);
            dot.Margin = new Thickness(0, 5, 10, 0);
            dot.VerticalAlignment = VerticalAlignment.Top;
            TextBlock message = Theme.Text(text, 12, "#DADADA");
            message.TextWrapping = TextWrapping.Wrap;
            message.TextTrimming = TextTrimming.CharacterEllipsis;
            message.MaxHeight = 48;
            message.VerticalAlignment = VerticalAlignment.Center;
            AutomationProperties.SetAutomationId(message, "BannerText");

            VectorPath glyph = Artwork.Line("M0,0 L8,8 M8,0 L0,8", "#9A9A9A", 1);
            Button dismiss = new Button();
            dismiss.Style = Theme.GetStyle("Round");
            dismiss.Width = 20;
            dismiss.Height = 20;
            dismiss.Margin = new Thickness(8, 0, 0, 0);
            dismiss.VerticalAlignment = VerticalAlignment.Top;
            dismiss.Content = glyph;
            dismiss.Click += delegate { HideBanner(); };
            AutomationProperties.SetName(dismiss, "Dismiss");

            DockPanel row = new DockPanel();
            DockPanel.SetDock(dot, Dock.Left);
            DockPanel.SetDock(dismiss, Dock.Right);
            row.Children.Add(dot);
            row.Children.Add(dismiss);
            row.Children.Add(message);
            banner.Child = row;
            banner.Visibility = Visibility.Visible;
            banner.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(140)));

            bannerTimer.Stop();
            if (kind != BannerKind.Error) bannerTimer.Start();
        }

        private void HideBanner()
        {
            bannerTimer.Stop();
            banner.Visibility = Visibility.Collapsed;
        }

        // ------------------------------------------------------------------ Modals

        private Task<string> ShowModal(string title, UIElement body, UIElement focus, params ModalButton[] buttons)
        {
            CloseModal(null);

            TextBlock heading = Theme.Text(title, 14.5, "#F0F0F0");
            heading.FontWeight = FontWeights.SemiBold;
            heading.TextWrapping = TextWrapping.Wrap;
            heading.Margin = new Thickness(0, 0, 0, 8);
            StackPanel actions = new StackPanel();
            actions.Orientation = Orientation.Horizontal;
            actions.HorizontalAlignment = HorizontalAlignment.Right;
            actions.Margin = new Thickness(0, 18, 0, 0);

            UIElement initialFocus = focus;
            foreach (ModalButton definition in buttons)
            {
                string result = definition.Result;
                Button button = Theme.Pill(definition.Text, definition.Style, "Modal_" + result);
                button.IsCancel = definition.IsCancel;
                button.IsDefault = definition.IsDefault;
                button.Margin = new Thickness(actions.Children.Count == 0 ? 0 : 10, 0, 0, 0);
                button.Click += delegate { CloseModal(result); };
                actions.Children.Add(button);
                // Destructive dialogs have no default button, so Cancel gets the focus instead.
                if (focus == null && (initialFocus == null || definition.IsDefault)) initialFocus = button;
            }

            StackPanel content = new StackPanel();
            content.Children.Add(heading);
            content.Children.Add(body);
            content.Children.Add(actions);

            Border card = new Border();
            card.Width = 430;
            card.HorizontalAlignment = HorizontalAlignment.Center;
            card.VerticalAlignment = VerticalAlignment.Center;
            card.Background = Theme.Brush("#212121");
            card.BorderBrush = Theme.Brush("#383838");
            card.BorderThickness = new Thickness(1);
            card.CornerRadius = new CornerRadius(8);
            card.Padding = new Thickness(20, 18, 20, 18);
            card.Child = content;

            modalLayer.Children.Clear();
            modalLayer.Children.Add(card);
            modalLayer.Visibility = Visibility.Visible;
            modalLayer.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(120)));
            Dispatcher.BeginInvoke(DispatcherPriority.Input, new Action(delegate
            {
                if (initialFocus != null) initialFocus.Focus();
            }));

            modalResult = new TaskCompletionSource<string>();
            return modalResult.Task;
        }

        private void CloseModal(string result)
        {
            TaskCompletionSource<string> pending = modalResult;
            if (pending == null) return;
            modalResult = null;
            modalLayer.Visibility = Visibility.Collapsed;
            modalLayer.Children.Clear();
            pending.SetResult(result);
        }

        private async Task<PackageSource> PickSource(bool isExtension, PickerMode mode)
        {
            string product = isExtension ? "Studio Composer" : "Asset Pack";
            PackageSource picked = null;
            StackPanel body = new StackPanel();
            UIElement focus = null;

            string intro = mode == PickerMode.UrlOnly
                ? "Enter a direct link to the ZIP file."
                : mode == PickerMode.LocalOnly
                    ? "Choose a ZIP file or an unpacked folder."
                    : "No package was found next to this app. Choose a ZIP file or folder, or enter a direct link.";
            body.Children.Add(Theme.Paragraph(intro));

            if (mode != PickerMode.UrlOnly)
            {
                Button zip = Theme.Pill("ZIP File...", "Secondary", "PickZip");
                zip.Click += delegate
                {
                    string path = AskForZip(product);
                    if (path == null) return;
                    picked = new PackageSource(SourceKind.Zip, path, null);
                    CloseModal("picked");
                };
                Button folder = Theme.Pill("Folder...", "Secondary", "PickFolder");
                folder.Margin = new Thickness(10, 0, 0, 0);
                folder.Click += delegate
                {
                    string path = FolderPicker.Show(new WindowInteropHelper(this).Handle, "Select the " + product + " folder");
                    if (path == null) return;
                    picked = new PackageSource(SourceKind.Folder, path, null);
                    CloseModal("picked");
                };
                StackPanel local = new StackPanel();
                local.Orientation = Orientation.Horizontal;
                local.Margin = new Thickness(0, 14, 0, 0);
                local.Children.Add(zip);
                local.Children.Add(folder);
                body.Children.Add(local);
                focus = zip;
            }

            if (mode != PickerMode.LocalOnly)
            {
                TextBox field = new TextBox();
                field.Style = Theme.GetStyle("Field");
                field.ContextMenu = Theme.EditMenu();
                AutomationProperties.SetName(field, "Download link");
                AutomationProperties.SetAutomationId(field, "UrlField");
                TextBlock hint = Theme.Text("https://", 12, "#666666");
                hint.Margin = new Thickness(11, 0, 0, 0);
                hint.VerticalAlignment = VerticalAlignment.Center;
                hint.IsHitTestVisible = false;
                TextBlock problem = Theme.Text("Enter a full address that starts with https:// or http://", 11.5, "#E5534B");
                problem.Margin = new Thickness(0, 6, 0, 0);
                problem.Visibility = Visibility.Collapsed;
                field.TextChanged += delegate
                {
                    hint.Visibility = field.Text.Length == 0 ? Visibility.Visible : Visibility.Collapsed;
                    problem.Visibility = Visibility.Collapsed;
                };

                TextBox checksum = new TextBox();
                checksum.Style = Theme.GetStyle("Field");
                checksum.ContextMenu = Theme.EditMenu();
                checksum.ToolTip = "Paste the expected SHA-256 supplied by the publisher";
                checksum.TextChanged += delegate { problem.Visibility = Visibility.Collapsed; };
                AutomationProperties.SetName(checksum, "Expected SHA-256");
                AutomationProperties.SetAutomationId(checksum, "ChecksumField");

                Button download = Theme.Pill("Install", "Accent", "InstallFromUrl");
                download.IsDefault = true;
                download.Margin = new Thickness(10, 0, 0, 0);
                download.Click += delegate
                {
                    if (InstallerCore.ParseHttpUrl(field.Text) == null)
                    {
                        problem.Text = "Enter a complete HTTP or HTTPS link.";
                        problem.Visibility = Visibility.Visible;
                        field.Focus();
                        return;
                    }
                    if (!InstallerCore.IsValidSha256(checksum.Text.Trim()))
                    {
                        problem.Text = "Enter the ZIP's 64-character SHA-256 checksum.";
                        problem.Visibility = Visibility.Visible;
                        checksum.Focus();
                        return;
                    }
                    picked = new PackageSource(SourceKind.Url, field.Text.Trim(), checksum.Text.Trim());
                    CloseModal("picked");
                };

                Grid input = new Grid();
                input.Children.Add(field);
                input.Children.Add(hint);
                DockPanel line = new DockPanel();
                line.Margin = new Thickness(0, 14, 0, 0);
                DockPanel.SetDock(download, Dock.Right);
                line.Children.Add(download);
                line.Children.Add(input);
                body.Children.Add(line);
                TextBlock label = Theme.Text("Expected SHA-256 from the publisher", 12, "#B0B0B0");
                label.Margin = new Thickness(0, 8, 0, 4);
                body.Children.Add(label);
                body.Children.Add(checksum);
                body.Children.Add(problem);
                if (mode == PickerMode.UrlOnly) focus = field;
            }

            string result = await ShowModal("Install " + product, body, focus,
                new ModalButton("Cancel", "cancel", "Secondary", true, false));
            return result == "picked" ? picked : null;
        }

        private string AskForZip(string product)
        {
            Microsoft.Win32.OpenFileDialog dialog = new Microsoft.Win32.OpenFileDialog();
            dialog.Title = "Select the " + product + " ZIP file";
            dialog.Filter = "ZIP files (*.zip)|*.zip";
            return dialog.ShowDialog(this) == true ? dialog.FileName : null;
        }
    }
}
