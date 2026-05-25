{ pkgs }: {
  deps = [
    pkgs.nodejs_20

    pkgs.playwright-driver
    pkgs.chromium

    pkgs.glib
    pkgs.gtk3
    pkgs.nss
    pkgs.nspr
    pkgs.dbus
    pkgs.atk
    pkgs.cups
    pkgs.libdrm
    pkgs.libxkbcommon
    pkgs.alsa-lib
    
    pkgs.xorg.libX11
    pkgs.xorg.libXcomposite
    pkgs.xorg.libXdamage
    pkgs.xorg.libXext
    pkgs.xorg.libXfixes
    pkgs.xorg.libXrandr
    pkgs.xorg.libxcb
    pkgs.xorg.libxshmfence
    pkgs.xorg.libXi
    pkgs.xorg.libXcursor
    pkgs.xorg.libXrender
    
    pkgs.mesa
    pkgs.pango
    pkgs.cairo
    pkgs.gdk-pixbuf
    pkgs.libGL
    
  ];
}