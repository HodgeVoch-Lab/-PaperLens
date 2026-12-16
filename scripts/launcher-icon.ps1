function New-LauncherIcon([string]$Png, [string]$Destination) {
    Add-Type -AssemblyName System.Drawing
    $source = [System.Drawing.Bitmap]::new($Png)
    $frames = [System.Collections.Generic.List[object]]::new()
    try {
        foreach ($size in 16, 24, 32, 48, 64, 128, 256) {
            $frame = [System.Drawing.Bitmap]::new($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
            try {
                $surface = [System.Drawing.Graphics]::FromImage($frame)
                try {
                    $surface.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceCopy
                    $surface.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
                    $surface.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
                    $surface.DrawImage($source, 0, 0, $size, $size)
                } finally {
                    $surface.Dispose()
                }
                $stream = [IO.MemoryStream]::new()
                try {
                    $frame.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
                    $frames.Add(@{ Size = $size; Bytes = $stream.ToArray() })
                } finally {
                    $stream.Dispose()
                }
            } finally {
                $frame.Dispose()
            }
        }
    } finally {
        $source.Dispose()
    }
    $writer = [IO.BinaryWriter]::new([IO.File]::Create($Destination))
    try {
        $writer.Write([uint16]0)
        $writer.Write([uint16]1)
        $writer.Write([uint16]$frames.Count)
        $offset = 6 + 16 * $frames.Count
        foreach ($frame in $frames) {
            $writer.Write([byte]($frame.Size % 256))
            $writer.Write([byte]($frame.Size % 256))
            $writer.Write([byte]0)
            $writer.Write([byte]0)
            $writer.Write([uint16]1)
            $writer.Write([uint16]32)
            $writer.Write([uint32]$frame.Bytes.Length)
            $writer.Write([uint32]$offset)
            $offset += $frame.Bytes.Length
        }
        foreach ($frame in $frames) {
            $writer.Write([byte[]]$frame.Bytes)
        }
    } finally {
        $writer.Dispose()
    }
}
