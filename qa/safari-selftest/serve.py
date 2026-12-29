"""Loopback server for the in-page Safari self-test. See README.md.
Usage: python3 -I serve.py GAME_ROOT PORT OUTPUT_DIR"""
import http.server,json,os,sys,base64,time,mimetypes
from urllib.parse import urlparse,unquote
ROOT=os.path.realpath(sys.argv[1]);HERE=os.path.dirname(os.path.realpath(__file__));OUT=os.path.realpath(sys.argv[3]);os.makedirs(OUT,exist_ok=True)
T={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.html':'text/html; charset=utf-8'}
class H(http.server.BaseHTTPRequestHandler):
 protocol_version='HTTP/1.1'
 def log_message(s,*a):pass
 def send(s,code,body,ct='text/plain'):
  s.send_response(code);s.send_header('Content-Type',ct);s.send_header('Content-Length',str(len(body)));s.send_header('Cache-Control','no-store');s.end_headers();s.wfile.write(body)
 def do_POST(s):
  n=int(s.headers.get('Content-Length',0));
  if n>30_000_000:return s.send(413,b'')
  d=json.loads(s.rfile.read(n));p=urlparse(s.path).path
  if p=='/__shot':
   name=os.path.basename(d['name'])+'.png';open(os.path.join(OUT,name),'wb').write(base64.b64decode(d['data'].split(',')[1]))
  elif p in('/__report','/__manual'):
   d['at']=time.strftime('%H:%M:%S');open(os.path.join(OUT,p[3:]+'.jsonl'),'a').write(json.dumps(d,ensure_ascii=False)+'\n')
  s.send(200,b'ok')
 def do_GET(s):
  p=unquote(urlparse(s.path).path)
  if p.startswith('/__h/'):f=os.path.join(HERE,os.path.basename(p))
  else:
   f=os.path.realpath(os.path.join(ROOT,p.lstrip('/') or 'index.html'))
   if not f.startswith(ROOT+os.sep):return s.send(404,b'')
  if not os.path.isfile(f):return s.send(404,b'')
  b=open(f,'rb').read()
  if p in('/','/index.html'):b=b.replace(b'<head>',b'<head><script src="/__h/inject.js"></script>',1)
  s.send(200,b,T.get(os.path.splitext(f)[1]) or mimetypes.guess_type(f)[0] or 'application/octet-stream')
srv=http.server.ThreadingHTTPServer(('127.0.0.1',int(sys.argv[2])),H);print('ready',flush=True);srv.serve_forever()
