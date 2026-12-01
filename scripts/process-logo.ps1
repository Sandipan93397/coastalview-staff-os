Add-Type -AssemblyName System.Drawing

$srcPath = "C:\Users\Suman chatterjee\.gemini\antigravity\brain\c6411440-72bc-4deb-9ea0-a87c0bcd8587\.user_uploaded\media_1795879943562_df86dcb6.jpg"
$src = [System.Drawing.Image]::FromFile($srcPath)

function Save-Resized($w, $h, $destPath, $format) {
    $parent = [System.IO.Path]::GetDirectoryName($destPath)
    if (!(Test-Path $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
    $bmp = New-Object System.Drawing.Bitmap $w, $h
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.DrawImage($src, 0, 0, $w, $h)
    $bmp.Save($destPath, $format)
    $g.Dispose()
    $bmp.Dispose()
    Write-Host ("Saved " + $destPath)
}

# 1. Web Public Assets
Save-Resized 512 512 "C:\Hotelstaffmanagment\apps\web\public\logo.png" ([System.Drawing.Imaging.ImageFormat]::Png)
Save-Resized 512 512 "C:\Hotelstaffmanagment\apps\web\public\coastal-view-logo.png" ([System.Drawing.Imaging.ImageFormat]::Png)
Copy-Item $srcPath "C:\Hotelstaffmanagment\apps\web\public\coastal-view-logo.jpg" -Force
Save-Resized 64 64 "C:\Hotelstaffmanagment\apps\web\public\favicon.png" ([System.Drawing.Imaging.ImageFormat]::Png)
Save-Resized 32 32 "C:\Hotelstaffmanagment\apps\web\public\favicon.ico" ([System.Drawing.Imaging.ImageFormat]::Png)

# 2. Android App Assets
Save-Resized 512 512 "C:\Hotelstaffmanagment\apps\staff-android\app\src\main\res\drawable\logo.png" ([System.Drawing.Imaging.ImageFormat]::Png)
Save-Resized 192 192 "C:\Hotelstaffmanagment\apps\staff-android\app\src\main\res\drawable\ic_launcher.png" ([System.Drawing.Imaging.ImageFormat]::Png)

# Mipmaps
$densities = @{
    "mipmap-mdpi" = 48
    "mipmap-hdpi" = 72
    "mipmap-xhdpi" = 96
    "mipmap-xxhdpi" = 144
    "mipmap-xxxhdpi" = 192
}

foreach ($entry in $densities.GetEnumerator()) {
    $dir = "C:\Hotelstaffmanagment\apps\staff-android\app\src\main\res\" + $entry.Key
    Save-Resized $entry.Value $entry.Value ($dir + "\ic_launcher.png") ([System.Drawing.Imaging.ImageFormat]::Png)
    Save-Resized $entry.Value $entry.Value ($dir + "\ic_launcher_round.png") ([System.Drawing.Imaging.ImageFormat]::Png)
}

$src.Dispose()
Write-Host "All assets generated successfully!"
