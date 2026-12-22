"""Generate fictional documents only. Run in the project directory."""
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import ImageReader
from PIL import Image, ImageDraw
from pathlib import Path

def sample(file,n):
    c=canvas.Canvas(str(file),pagesize=(612,792),pageCompression=1,invariant=1)
    c.setAuthor("SOURCE_METADATA_ONLY")
    def text(x,y,s,font="Helvetica",size=11,color="#23332F"):
        c.setFillColor(HexColor(color)); c.setFont(font,size); c.drawString(x,792-y,s)
    def block(x,y,w,h,color):
        c.setFillColor(HexColor(color)); c.rect(x,792-y-h,w,h,fill=1,stroke=0)
    for i in range(1,n+1):
        block(0,0,612,9,"#175844")
        block(48,49,17,17,"#175844");block(56,55,9,11,"#B9DD74")
        text(75,63,"Mossfield", "Helvetica-Bold",16)
        text(425,61,"SAMPLE  /  FICTIONAL DATA", "Helvetica-Bold",9,"#43685B")
        text(48,137,"Site visit record" if i%2 else "Project handover", "Times-Bold",33)
        text(48,166,"Field operations     /     North garden     /     Record %03d"%i,"Helvetica",12,"#43685B")
        block(48,201,516,126,"#EFF4EF")
        for row,(label,v) in enumerate([("Coordinator","Casey Reed" if i%2 else "Morgan Lane"),("Email","casey.reed@example.com" if i%2 else "morgan.lane@example.org"),("Phone","+1 (202) 555-0146"),("File number","8439 4136 2001")]):
            y=227+row*26
            text(66,y,label,"Helvetica-Bold",10,"#43685B");text(199,y,v,"Helvetica",12)
        text(48,379,"Inspection notes","Helvetica-Bold",16)
        text(48,410,"The team checked the irrigation system and replaced two worn seals.","Helvetica",12)
        text(48,431,"Water pressure stayed within the recommended range for this site.","Helvetica",12)
        text(48,465,"Casey Reed will confirm the next site visit with the maintenance team.","Helvetica",12)
        text(48,486,"The project log includes a full list of parts and inspection dates.","Helvetica",12)
        block(48,535,516,1,"#C7D4CD")
        text(48,574,"Next steps","Helvetica-Bold",16)
        text(48,605,"Review the updated schedule before the next delivery.","Helvetica",12)
        if i%2==0:
            text(48,637,"Send a copy to casey.reed@example.com for the site file.","Helvetica",12)
        block(48,710,516,1,"#C7D4CD")
        text(48,737,"Training document  •  No real contact details","Helvetica",10,"#43685B")
        text(513,737,"%d  /  %d"%(i,n),"Helvetica-Bold",10)
        c.showPage()
    c.save()

def extra(folder):
    import pymupdf as f
    path=folder/'edge.pdf'
    doc=f.open()
    p=doc.new_page()
    p.insert_text((45,44),'Visible heading and searchable content')
    p.insert_text((45,75),'CONFIDENTIAL',render_mode=3)
    p.insert_text((45,105),'INVISIBLEWHITE',color=(1,1,1))
    p.insert_text((45,140),'COVERED-SECRET')
    p.draw_rect((40,120,300,153),color=(0,0,0),fill=(0,0,0))
    p.insert_text((45,180),'Contact: Alex')
    p.insert_text((45,195),'Smith took the call.')
    p.add_text_annot((400,400),'ANNOTATION_SECRET')
    p.insert_link({"kind":f.LINK_URI,"from":f.Rect(45,25,200,44),"uri":"https://redacted.example.com/SECRET_LINK"})
    p=doc.new_page()
    p.insert_text((72,72),'The rotation test email test.rot@example.org')
    p.insert_text((72,142),'Some ordinary text is retained')
    p.set_rotation(90)
    p=doc.new_page()
    im=Image.new('RGB',(500,250),'white')
    ImageDraw.Draw(im).text((30,45),'IMAGE_ONLY_PRIVATE',fill='black',font_size=27)
    p.insert_image((0,0,500,250),stream=im._repr_png_())
    doc.embfile_add("attach.txt",b"SECRET_ATTACHMENT")
    doc.save(path)
    p=doc.new_page()
    p.add_redact_annot((10,10,100,120))
    doc.save(folder/'redact.pdf')
    doc.close()
    # Names covered by hand, with new visible text on top.
    doc=f.open()
    for fill,color,label in [((0,0,0),(1,1,1),'WITHHELD LABEL'),((1,1,1),(0,0,0),'Morgan Lane')]:
        p=doc.new_page()
        p.insert_text((45,44),'Visible heading and searchable content')
        p.insert_text((45,140),'COVERED-SECRET')
        p.draw_rect((40,120,300,153),color=fill,fill=fill)
        p.insert_text((45,140),label,color=color)
    doc.save(folder/'covered.pdf')
    doc.close()
    doc=f.open()
    p=doc.new_page()
    w=f.Widget(); w.field_name="Text";w.field_type=f.PDF_WIDGET_TYPE_TEXT;w.rect=f.Rect(10,10,100,40)
    p.add_widget(w)
    doc.save(folder/'form.pdf')
    doc.close()
    doc=f.open();p=doc.new_page();p.insert_text((72,72),"encrypted")
    doc.save(folder/'locked.pdf',encryption=f.PDF_ENCRYPT_AES_256,user_pw="private",owner_pw="private-owner")
    doc.close()

def scans(folder):
    """Every page has pixels only. Never embed a source text layer."""
    import pymupdf as f
    doc=f.open()
    for i in range(100):
        art=f.open()
        original=art.new_page(width=380,height=210)
        original.insert_text((32,46),"Garden inspection report",fontname="hebo",fontsize=19)
        original.insert_text((32,92),"Private name: Casey Reed",fontsize=17)
        original.insert_text((32,135),"Public notes remain searchable.",fontsize=16)
        original.insert_text((32,175),f"Record number {i+1:03d}",fontsize=14)
        pix=original.get_pixmap(matrix=f.Matrix(3.5,3.5),colorspace=f.csGRAY)
        page=doc.new_page(width=380,height=210)
        page.insert_image(page.rect,stream=pix.tobytes("png"))
        assert not page.get_text().strip()
        art.close()
    doc.save(folder/"scans.pdf",deflate=True)
    doc.close()

if __name__=='__main__':
    # The demo is tracked independently. Never overwrite it during tests.
    folder=Path('tmp/pdfs')
    folder.mkdir(exist_ok=True,parents=True)
    sample(folder/'hundred.pdf',100)
    extra(folder)
    scans(folder)
