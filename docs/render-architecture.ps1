param(
  [string]$SvgPath = (Join-Path $PSScriptRoot 'architecture.svg'),
  [string]$PngPath = (Join-Path $PSScriptRoot 'architecture.png')
)

# Render the intentionally simple SVG subset used by architecture.svg without
# downloading a renderer. Windows / System.Drawing is required for this helper.
Add-Type -AssemblyName System.Drawing
[xml]$diagram = Get-Content -LiteralPath $SvgPath -Raw -Encoding UTF8
$root = $diagram.DocumentElement
$bitmap = New-Object System.Drawing.Bitmap([int]$root.GetAttribute('width'), [int]$root.GetAttribute('height'))
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
$format = [System.Drawing.StringFormat]::GenericTypographic.Clone()
$format.FormatFlags = $format.FormatFlags -bor [System.Drawing.StringFormatFlags]::NoWrap

function New-DiagramBrush([string]$color) {
  return New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml($color))
}

try {
  foreach ($element in $root.ChildNodes) {
    if ($element.LocalName -eq 'rect') {
      $x = [single]$element.GetAttribute('x'); $y = [single]$element.GetAttribute('y')
      $w = [single]$element.GetAttribute('width'); $h = [single]$element.GetAttribute('height')
      $r = [single]$element.GetAttribute('rx')
      $shape = New-Object System.Drawing.Drawing2D.GraphicsPath
      if ($r -gt 0) {
        $d = 2 * $r
        $shape.AddArc($x, $y, $d, $d, 180, 90)
        $shape.AddArc(($x + $w - $d), $y, $d, $d, 270, 90)
        $shape.AddArc(($x + $w - $d), ($y + $h - $d), $d, $d, 0, 90)
        $shape.AddArc($x, ($y + $h - $d), $d, $d, 90, 90)
        $shape.CloseFigure()
      } else { $shape.AddRectangle([System.Drawing.RectangleF]::new($x, $y, $w, $h)) }
      $brush = New-DiagramBrush $element.GetAttribute('fill')
      $graphics.FillPath($brush, $shape)
      $brush.Dispose()
      if ($element.HasAttribute('stroke')) {
        $pen = New-Object System.Drawing.Pen([System.Drawing.ColorTranslator]::FromHtml($element.GetAttribute('stroke')), 1)
        $graphics.DrawPath($pen, $shape)
        $pen.Dispose()
      }
      $shape.Dispose()
    } elseif ($element.LocalName -eq 'text') {
      $style = [System.Drawing.FontStyle]::Regular
      if ($element.GetAttribute('font-weight') -eq '700') { $style = [System.Drawing.FontStyle]::Bold }
      $font = [System.Drawing.Font]::new($element.GetAttribute('font-family'), [single]$element.GetAttribute('font-size'), $style, [System.Drawing.GraphicsUnit]::Pixel)
      $brush = New-DiagramBrush $element.GetAttribute('fill')
      # SVG y is a baseline; GDI+ uses the top of the font's em box.
      $ascent = $font.Size * $font.FontFamily.GetCellAscent($style) / $font.FontFamily.GetEmHeight($style)
      $point = [System.Drawing.PointF]::new([single]$element.GetAttribute('x'), ([single]$element.GetAttribute('y') - $ascent))
      $graphics.DrawString($element.InnerText, $font, $brush, $point, $format)
      $brush.Dispose(); $font.Dispose()
    } elseif ($element.LocalName -eq 'line') {
      $pen = [System.Drawing.Pen]::new([System.Drawing.ColorTranslator]::FromHtml($element.GetAttribute('stroke')), [single]$element.GetAttribute('stroke-width'))
      $cap = [System.Drawing.Drawing2D.AdjustableArrowCap]::new(4, 5, $true)
      $pen.CustomEndCap = $cap
      $graphics.DrawLine($pen, [single]$element.GetAttribute('x1'), [single]$element.GetAttribute('y1'), [single]$element.GetAttribute('x2'), [single]$element.GetAttribute('y2'))
      $pen.Dispose(); $cap.Dispose()
    }
  }
  $bitmap.Save([System.IO.Path]::GetFullPath($PngPath), [System.Drawing.Imaging.ImageFormat]::Png)
  Write-Output ('Rendered ' + [System.IO.Path]::GetFullPath($PngPath))
} finally {
  $format.Dispose(); $graphics.Dispose(); $bitmap.Dispose()
}
