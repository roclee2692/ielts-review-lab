import json,subprocess,wave,sys,tempfile,pathlib
path=pathlib.Path(sys.argv[1])
item=json.loads(pathlib.Path('macos/listening.json').read_text())
item['cues']=[]
with tempfile.TemporaryDirectory() as tmp,wave.open(str(path/item['audio']),'wb') as out:
    out.setparams((1,2,22050,0,'NONE',''))
    for i,line in enumerate(item['lines']):
        a=tmp+'/'+str(i)+'.aiff'
        subprocess.run(['say','-v','Daniel','-r','150','-o',a,line],check=True)
        subprocess.run(['afconvert','-f','WAVE','-d','LEI16@22050',a,a+'.wav'],check=True)
        with wave.open(a+'.wav') as clip:
            assert clip.getnchannels()==1 and clip.getnframes()>22050
            item['cues'].append(out.tell()/22050)
            out.writeframes(clip.readframes(clip.getnframes()))
            out.writeframes(bytes(22050))
    item['cues'].append(out.tell()/22050)
print(item['cues'])
(path/'audio.json').write_text(json.dumps(item,ensure_ascii=False))
