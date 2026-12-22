"""Verify the outputs of browser_test.py with Poppler, PDFium and pypdf."""
import re, subprocess, sys
from pathlib import Path
from pypdf import PdfReader
import pypdfium2 as pdfium
from PIL import Image

folder=Path('tmp/pdfs')
def check(file,n,bad):
    path=folder/(file+'-out.pdf')
    poppler=None
    if sys.platform.startswith("linux"):
        poppler=subprocess.check_output(['pdftotext',str(path),'-']).decode().split('\f')
    reader=PdfReader(path,strict=True)
    viewer=pdfium.PdfDocument(path)
    assert len(reader.pages)==len(viewer)==n
    assert not reader.metadata
    assert all(k not in reader.root_object for k in ['/Names','/Metadata','/AcroForm','/OpenAction','/AA','/Outlines','/OCProperties'])
    for i,page in enumerate(reader.pages):
        assert '/Annots' not in page and '/Metadata' not in page
        texts=[viewer[i].get_textpage().get_text_bounded(),page.extract_text()]
        if poppler is not None: texts.append(poppler[i])
        for text in texts:
            if file=="omit":
                if i==0: assert not text.strip()
                else: assert "Morgan" in text
            t=re.sub(r'\s+','',text.casefold())
            for secret in bad:
                assert secret.casefold() not in t,(file,i+1,secret)
            if file=='single':
                assert 'record077' in t and 'caseyreed' in t
            if file=='rotated':
                assert 'ordinarytext' in t and page.mediabox.width>page.mediabox.height
            if file in ('hundred','selection'):
                original=i+1 if file=='hundred' else [2,4,5,8,9,100][i]
                assert re.findall(r'record(\d{3})',t)==['%03d'%original]
                for phrase in ['inspectionnotes','includesafull','irrigationsystem']:
                    assert phrase in t, (file,i+1,phrase,t)
                if original%2==0: assert 'morganlane' in t
            if file in ("scans","scan-selection"):
                assert "gardeninspectionreport" in t and "publicnotesremainsearchable" in t,(i,t)
            if file=='covered':
                assert 'visibleheading' in t and ('withheldlabel','morganlane')[i] in t,(i,t)
            if file=='edge':
                if i==0:assert 'visibleheading' in t
                if i==1:assert 'ordinarytext' in t
                if i==2:assert not t
        # Inspect the underlying lossless image, independent of the viewer.
        resources=page['/Resources']['/XObject']
        assert list(resources)==['/P']
        stream=resources['/P']
        assert stream['/Subtype']=='/Image' and stream['/Filter']=='/FlateDecode'
        image=Image.frombytes('RGB',(stream['/Width'],stream['/Height']),stream.get_data())
        scale=image.width/float(page.mediabox.width)
        def black(box):
            crop=image.crop(tuple(round(x*scale) for x in box))
            assert not crop.getbbox(),(file,i,box)
        if file in ('hundred','selection'):
            for r in [(199,245,327,252),(199,271,295,278),(199,298,284,304),(48,457,113,464)]:
                black(r)
            if original%2: black((199,219,263,226))
            else: black((135,631,260,637))
        if file=='edge' and i==2:black((1,1,470,157))
        if (file=='edge' and i==1) or file=='rotated':black((766.71,183.88,781.83,289.20))
        if file=="omit":
            black((1,706,611,791))
            assert image.crop((0,0,image.width,500)).getextrema()[0][1]>200
        if file in ("scans","scan-selection"):
            # Name location in the input fixture, including the descender.
            black((142,79,232,95))
            assert image.crop((80,60,850,155)).convert("L").getextrema()[0]<40
        if file=="demo" and i==1:black((49,39,160,60))
    print(file,n,'pages passed')
check('hundred',100,['casey','reed','example.','+1(202)','555-0146','843941362001','SOURCE_METADATA_ONLY'])
check('edge',3,['Alex','Smith','CONFIDENTIAL','INVISIBLEWHITE','COVERED','IMAGE_ONLY','ANNOTATION_SECRET','SECRET_LINK','SECRET_ATTACHMENT','example.'])
check('covered',2,['COVERED','SECRET'])
check('demo',2,['casey','reed','example.','+1(202)','555-0146','843941362001'])
check("omit",2,["Trainingdocument","norealcontactdetails"])
check("scans",100,["casey","reed"])
check("single",1,["morganlane","record076","record078"])
check("selection",6,["casey","reed","example.","555-0146","843941362001"])
check("scan-selection",2,["casey","reed"])
check("rotated",1,["visibleheading","example.","confidential"])

def compare_selection(subset,full,numbers):
    """Compare every decoded pixel with the same redacted page in a full build."""
    def pixels(page):
        return page['/Resources']['/XObject']['/P'].get_data()
    selected=PdfReader(folder/(subset+'-out.pdf'),strict=True)
    reference=PdfReader(folder/(full+'-out.pdf'),strict=True)
    assert len(selected.pages)==len(numbers)
    for page,n in zip(selected.pages,numbers):
        assert pixels(page)==pixels(reference.pages[n-1]),(subset,n)
    print(subset,'matches original pages',numbers)

compare_selection('selection','hundred',[2,4,5,8,9,100])
compare_selection('scan-selection','scans',[2,5])
compare_selection('rotated','edge',[2])
