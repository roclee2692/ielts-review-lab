import AppKit
let dest=URL(fileURLWithPath:CommandLine.arguments[1])
for dim in [16,32,128,256,512] {
    for scale in [1,2] {
        let side=CGFloat(dim*scale)
        let image=NSImage(size:NSSize(width:side,height:side))
        image.lockFocus()
        NSColor(srgbRed:0.10,green:0.38,blue:0.34,alpha:1).setFill()
        NSBezierPath(roundedRect:NSRect(x:side*0.065,y:side*0.065,width:side*0.87,height:side*0.87),xRadius:side*0.195,yRadius:side*0.195).fill()
        for i in 0..<5 {
            let height=side*[0.19,0.36,0.55,0.30,0.17][i]
            (i==2 ? NSColor(srgbRed:0.99,green:0.8,blue:0.44,alpha:1):NSColor.white).setFill()
            NSBezierPath(roundedRect:NSRect(x:side*(0.21+0.125*CGFloat(i)),y:(side-height)/2,width:side*0.08,height:height),xRadius:side*0.04,yRadius:side*0.04).fill()
        }
        image.unlockFocus()
        let png=NSBitmapImageRep(data:image.tiffRepresentation!)!.representation(using:.png,properties:[:])!
        let name="icon_\(dim)x\(dim)"+(scale==2 ? "@2x":"")+".png"
        try png.write(to:dest.appendingPathComponent(name))
    }
}
