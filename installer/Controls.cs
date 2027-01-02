using System;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;
using System.Windows.Media.Animation;
using Ellipse = System.Windows.Shapes.Ellipse;
using Rectangle = System.Windows.Shapes.Rectangle;
using VectorPath = System.Windows.Shapes.Path;

namespace StudioComposerInstaller
{
    internal sealed class ModalButton
    {
        public readonly string Text;
        public readonly string Result;
        public readonly string Style;
        public readonly bool IsCancel;
        public readonly bool IsDefault;

        public ModalButton(string text, string result, string style, bool isCancel, bool isDefault)
        {
            Text = text;
            Result = result;
            Style = style;
            IsCancel = isCancel;
            IsDefault = isDefault;
        }
    }

    internal sealed class MenuEntry
    {
        public readonly string Header;
        public readonly bool IsEnabled;
        public readonly Action Invoke;

        public MenuEntry(string header, bool isEnabled, Action invoke)
        {
            Header = header;
            IsEnabled = isEnabled;
            Invoke = invoke;
        }
    }

    /// <summary>One product: artwork, title, status (or live progress), info popover and actions.</summary>
    internal sealed class ItemRow : Border
    {
        private const double ActionWidth = 106;

        public readonly SplitButton Split = new SplitButton();
        public readonly Button InfoButton = new Button();
        public Func<UIElement> BuildInfo;
        public event Action CancelRequested;

        private readonly TextBlock description = Theme.Text("", 11.5, "#8E8E8E");
        private readonly TextBlock status = Theme.Text("", 11.5, "#A8A8A8");
        private readonly Ellipse dot = Artwork.Dot("#888888");
        private readonly WrapPanel meta = new WrapPanel();
        private readonly StackPanel progressPanel = new StackPanel();
        private readonly TextBlock progressText = Theme.Text("", 11.5, "#A8A8A8");
        private readonly ThinProgressBar progressBar = new ThinProgressBar();
        private readonly Button cancelButton;
        private readonly Popup infoPopup = new Popup();
        private readonly Border infoCard = new Border();
        private DateTime infoClosedAt = DateTime.MinValue;

        public ItemRow(string title, UIElement tile, string automationId)
        {
            MinHeight = 82;
            Background = Theme.Brush("#1E1E1E");
            BorderBrush = Theme.Brush("#282828");
            BorderThickness = new Thickness(0, 0, 0, 1);
            Padding = new Thickness(24, 0, 24, 0);
            MouseEnter += delegate { Background = Theme.Brush("#252525"); };
            MouseLeave += delegate { Background = Theme.Brush("#1E1E1E"); };

            TextBlock heading = Theme.Text(title, 13.5, "#EDEDED");
            heading.FontWeight = FontWeights.SemiBold;

            // The two halves share a line when there is room and wrap cleanly when there is not.
            description.Margin = new Thickness(0, 3, 14, 0);
            StackPanel statusGroup = new StackPanel();
            statusGroup.Orientation = Orientation.Horizontal;
            statusGroup.Margin = new Thickness(0, 3, 0, 0);
            dot.Margin = new Thickness(0, 1, 6, 0);
            dot.VerticalAlignment = VerticalAlignment.Center;
            statusGroup.Children.Add(dot);
            statusGroup.Children.Add(status);
            meta.Children.Add(description);
            meta.Children.Add(statusGroup);
            AutomationProperties.SetAutomationId(status, automationId + "Status");

            progressText.Margin = new Thickness(0, 3, 0, 8);
            progressText.TextTrimming = TextTrimming.CharacterEllipsis;
            AutomationProperties.SetAutomationId(progressText, automationId + "Progress");
            progressPanel.Children.Add(progressText);
            progressPanel.Children.Add(progressBar);
            progressPanel.Visibility = Visibility.Collapsed;

            StackPanel text = new StackPanel();
            text.VerticalAlignment = VerticalAlignment.Center;
            text.Margin = new Thickness(14, 0, 16, 0);
            text.Children.Add(heading);
            text.Children.Add(meta);
            text.Children.Add(progressPanel);

            InfoButton.Style = Theme.GetStyle("Round");
            InfoButton.Width = 20;
            InfoButton.Height = 20;
            InfoButton.VerticalAlignment = VerticalAlignment.Center;
            TextBlock letter = Theme.Text("i", 12, "#B4B4B4");
            letter.FontFamily = new FontFamily("Georgia");
            letter.FontStyle = FontStyles.Italic;
            InfoButton.Content = letter;
            InfoButton.Click += delegate { ToggleInfo(); };
            AutomationProperties.SetName(InfoButton, title + " details");
            AutomationProperties.SetAutomationId(InfoButton, automationId + "Info");
            BuildInfoPopup();

            Split.Width = ActionWidth;
            AutomationProperties.SetAutomationId(Split.Primary, automationId + "Action");
            AutomationProperties.SetAutomationId(Split.Chevron, automationId + "Menu");
            AutomationProperties.SetName(Split.Chevron, title + " options");
            cancelButton = Theme.Pill("Cancel", "Secondary", automationId + "Cancel");
            cancelButton.Width = ActionWidth;
            cancelButton.Visibility = Visibility.Collapsed;
            cancelButton.Click += delegate
            {
                cancelButton.IsEnabled = false;
                progressText.Text = "Cancelling...";
                if (CancelRequested != null) CancelRequested();
            };
            Grid actions = new Grid();
            actions.Margin = new Thickness(14, 0, 0, 0);
            actions.VerticalAlignment = VerticalAlignment.Center;
            actions.Children.Add(Split);
            actions.Children.Add(cancelButton);

            Grid layout = new Grid();
            layout.ColumnDefinitions.Add(Theme.AutoColumn());
            layout.ColumnDefinitions.Add(Theme.StarColumn());
            layout.ColumnDefinitions.Add(Theme.AutoColumn());
            layout.ColumnDefinitions.Add(Theme.AutoColumn());
            Grid.SetColumn(text, 1);
            Grid.SetColumn(InfoButton, 2);
            Grid.SetColumn(infoPopup, 2);
            Grid.SetColumn(actions, 3);
            layout.Children.Add(tile);
            layout.Children.Add(text);
            layout.Children.Add(InfoButton);
            layout.Children.Add(infoPopup);
            layout.Children.Add(actions);
            Child = layout;
        }

        public void SetStatus(string descriptionText, string statusText, string dotColor)
        {
            description.Text = descriptionText;
            status.Text = statusText;
            dot.Fill = Theme.Brush(dotColor);
        }

        public void BeginProgress(string text)
        {
            infoPopup.IsOpen = false;
            meta.Visibility = Visibility.Collapsed;
            progressPanel.Visibility = Visibility.Visible;
            Split.Visibility = Visibility.Hidden;
            cancelButton.Visibility = Visibility.Visible;
            progressBar.Reset();
            ShowProgress(new OpProgress(-1, text, false));
        }

        public void ShowProgress(OpProgress progress)
        {
            progressText.Text = progress.Text;
            progressBar.SetFraction(progress.Fraction);
            cancelButton.IsEnabled = progress.CanCancel;
        }

        public void EndProgress()
        {
            progressBar.Reset();
            progressPanel.Visibility = Visibility.Collapsed;
            meta.Visibility = Visibility.Visible;
            cancelButton.Visibility = Visibility.Collapsed;
            Split.Visibility = Visibility.Visible;
        }

        private void BuildInfoPopup()
        {
            const double Shadow = 12;
            infoCard.Margin = new Thickness(Shadow);
            infoCard.MaxWidth = 380;
            infoCard.Background = Theme.Brush("#232323");
            infoCard.BorderBrush = Theme.Brush("#3A3A3A");
            infoCard.BorderThickness = new Thickness(1);
            infoCard.CornerRadius = new CornerRadius(8);
            infoCard.Padding = new Thickness(14, 12, 14, 12);
            infoPopup.Child = infoCard;
            infoPopup.AllowsTransparency = true;
            infoPopup.PopupAnimation = PopupAnimation.Fade;
            infoPopup.StaysOpen = false;
            infoPopup.PlacementTarget = InfoButton;
            infoPopup.Placement = PlacementMode.Custom;
            infoPopup.CustomPopupPlacementCallback = Theme.AlignRight(InfoButton, Shadow, 6);
            infoPopup.Closed += delegate { infoClosedAt = DateTime.UtcNow; };
        }

        private void ToggleInfo()
        {
            // The click that dismisses the popover also lands on the button; do not reopen it.
            if ((DateTime.UtcNow - infoClosedAt).TotalMilliseconds < 250 || BuildInfo == null) return;
            infoCard.Child = BuildInfo();
            infoPopup.IsOpen = true;
        }
    }

    internal enum SplitButtonMode
    {
        Install,
        Installed,
        Update
    }

    /// <summary>A pill with a main action and a chevron that opens a menu.</summary>
    internal sealed class SplitButton : Border
    {
        public readonly Button Primary = new Button();
        public readonly Button Chevron = new Button();
        public Func<IList<MenuEntry>> BuildMenu;

        private readonly Border divider = new Border();
        private readonly VectorPath arrow = Artwork.Line("M0,0 L3.5,3.5 7,0", "#E5E5E5", 1.2);
        private DateTime menuClosedAt = DateTime.MinValue;

        public SplitButton()
        {
            Height = 28;
            CornerRadius = new CornerRadius(14);
            divider.Width = 1;
            divider.Margin = new Thickness(0, 6, 0, 6);
            arrow.Margin = new Thickness(0, 1, 3, 0);
            Chevron.Content = arrow;
            Chevron.Click += delegate { OpenMenu(); };

            Grid layout = new Grid();
            layout.ColumnDefinitions.Add(Theme.StarColumn());
            layout.ColumnDefinitions.Add(Theme.AutoColumn());
            layout.ColumnDefinitions.Add(Theme.AutoColumn());
            Chevron.Width = 26;
            Grid.SetColumn(divider, 1);
            Grid.SetColumn(Chevron, 2);
            layout.Children.Add(Primary);
            layout.Children.Add(divider);
            layout.Children.Add(Chevron);
            Child = layout;

            IsEnabledChanged += delegate { Opacity = IsEnabled ? 1 : 0.45; };
            SetMode(SplitButtonMode.Install);
        }

        public void SetInstalled(bool installed)
        {
            SetMode(installed ? SplitButtonMode.Installed : SplitButtonMode.Install);
        }

        public void SetMode(SplitButtonMode mode)
        {
            bool accent = mode != SplitButtonMode.Installed;
            string variant = accent ? "Accent" : "Secondary";
            Primary.Content = mode == SplitButtonMode.Update ? "Update" : (mode == SplitButtonMode.Installed ? "Uninstall" : "Install");
            Primary.Style = Theme.GetStyle("SplitLeft" + variant);
            Chevron.Style = Theme.GetStyle("SplitRight" + variant);
            Background = Theme.Brush(accent ? "#066CE7" : "#343434");
            divider.Background = Theme.Brush(accent ? "#559DF2" : "#505050");
            arrow.Stroke = Theme.Brush(accent ? "#FFFFFF" : "#E5E5E5");
        }

        private void OpenMenu()
        {
            if ((DateTime.UtcNow - menuClosedAt).TotalMilliseconds < 250 || BuildMenu == null) return;
            ContextMenu menu = new ContextMenu();
            menu.Style = Theme.GetStyle("Menu");
            foreach (MenuEntry entry in BuildMenu())
            {
                if (entry == null)
                {
                    Separator line = new Separator();
                    line.Style = Theme.GetStyle("MenuLine");
                    menu.Items.Add(line);
                    continue;
                }
                Action invoke = entry.Invoke;
                MenuItem item = new MenuItem();
                item.Style = Theme.GetStyle("MenuItem");
                item.Header = entry.Header;
                item.IsEnabled = entry.IsEnabled;
                item.Click += delegate { invoke(); };
                menu.Items.Add(item);
            }
            menu.PlacementTarget = this;
            menu.Placement = PlacementMode.Custom;
            menu.CustomPopupPlacementCallback = Theme.AlignRight(this, 12, 4);
            menu.Closed += delegate { menuClosedAt = DateTime.UtcNow; };
            menu.IsOpen = true;
        }
    }

    internal sealed class ThinProgressBar : Grid
    {
        private const double SlugWidth = 0.3;

        private readonly ScaleTransform scale = new ScaleTransform(0, 1);
        private readonly TranslateTransform slide = new TranslateTransform();
        private bool indeterminate;

        public ThinProgressBar()
        {
            Height = 3;
            ClipToBounds = true;
            Background = Theme.Brush("#333333");
            Rectangle fill = new Rectangle();
            fill.Fill = Theme.Brush("#066CE7");
            TransformGroup transform = new TransformGroup();
            transform.Children.Add(scale);
            transform.Children.Add(slide);
            fill.RenderTransform = transform;
            Children.Add(fill);
            SizeChanged += delegate { if (indeterminate) StartSliding(); };
        }

        public void Reset()
        {
            indeterminate = false;
            slide.BeginAnimation(TranslateTransform.XProperty, null);
            scale.BeginAnimation(ScaleTransform.ScaleXProperty, null);
            slide.X = 0;
            scale.ScaleX = 0;
        }

        public void SetFraction(double fraction)
        {
            if (fraction < 0)
            {
                if (indeterminate) return;
                indeterminate = true;
                StartSliding();
                return;
            }
            if (indeterminate) Reset();
            scale.BeginAnimation(ScaleTransform.ScaleXProperty,
                new DoubleAnimation(Math.Min(1, fraction), TimeSpan.FromMilliseconds(160)));
        }

        private void StartSliding()
        {
            scale.BeginAnimation(ScaleTransform.ScaleXProperty, null);
            scale.ScaleX = SlugWidth;
            DoubleAnimation animation = new DoubleAnimation(-SlugWidth * ActualWidth, ActualWidth, TimeSpan.FromMilliseconds(1200));
            animation.RepeatBehavior = RepeatBehavior.Forever;
            slide.BeginAnimation(TranslateTransform.XProperty, animation);
        }
    }

    /// <summary>Label and value pairs for the info popover.</summary>
    internal sealed class FactList : Grid
    {
        public FactList(string title)
        {
            ColumnDefinitions.Add(Theme.AutoColumn());
            ColumnDefinitions.Add(Theme.StarColumn());
            RowDefinitions.Add(Theme.AutoRow());
            TextBlock heading = Theme.Text(title, 12.5, "#EDEDED");
            heading.FontWeight = FontWeights.SemiBold;
            Grid.SetColumnSpan(heading, 2);
            Children.Add(heading);
        }

        public void Add(string label, string value)
        {
            int row = RowDefinitions.Count;
            RowDefinitions.Add(Theme.AutoRow());
            TextBlock name = Theme.Text(label, 11.5, "#8A8A8A");
            name.Margin = new Thickness(0, 7, 16, 0);
            TextBlock text = Theme.Text(value, 11.5, "#D4D4D4");
            text.Margin = new Thickness(0, 7, 0, 0);
            text.TextWrapping = TextWrapping.Wrap;
            Grid.SetRow(name, row);
            Grid.SetRow(text, row);
            Grid.SetColumn(text, 1);
            Children.Add(name);
            Children.Add(text);
        }
    }

}
