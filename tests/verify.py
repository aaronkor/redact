"""Verify the outputs of browser_test.py with Poppler, PDFium and pypdf."""
import re, subprocess
from pathlib import Path
from pypdf import PdfReader
import pypdfium2 as pdfium
from PIL import Image

folder=Path('tmp/pdfs')
def check(file,n,bad):
    path=folder/(file+'-out.pdf')
    poppler=subprocess.check_output(['pdftotext',str(path),'-']).decode().split('\f')
    reader=PdfReader(path,strict=True)
    viewer=pdfium.PdfDocument(path)
    assert len(reader.pages)==len(viewer)==n
    assert not reader.metadata
    assert all(k not in reader.root_object for k in ['/Names','/Metadata','/AcroForm','/OpenAction','/AA','/Outlines','/OCProperties'])
    for i,page in enumerate(reader.pages):
        assert '/Annots' not in page and '/Metadata' not in page
        texts=[poppler[i],viewer[i].get_textpage().get_text_bounded(),page.extract_text()]
        for text in texts:
            t=re.sub(r'\s+','',text.casefold())
            for secret in bad:
                assert secret.casefold() not in t,(file,i+1,secret)
            if file=='hundred':
                for phrase in ['inspectionnotes','includesafull','record%03d'%(i+1),'irrigationsystem']:
                    assert phrase in t, (file,i+1,phrase,t)
                if i%2: assert 'morganlane' in t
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
        if file=='hundred':
            for r in [(199,245,327,252),(199,271,295,278),(199,298,284,304),(48,457,113,464)]:
                black(r)
            if i%2==0: black((199,219,263,226))
            else: black((135,631,260,637))
        if file=='edge' and i==2:black((1,1,470,157))
    print(file,n,'pages passed')
check('hundred',100,['casey','reed','example.','+1(202)','555-0146','843941362001','SOURCE_METADATA_ONLY'])
check('edge',3,['Alex','Smith','CONFIDENTIAL','INVISIBLEWHITE','COVERED','IMAGE_ONLY','ANNOTATION_SECRET','SECRET_LINK','SECRET_ATTACHMENT','example.'])
check('demo',2,['casey','reed','example.','+1(202)','555-0146','843941362001'])
