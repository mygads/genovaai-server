import json, urllib.request, urllib.error, uuid, time, pathlib, sys, ssl
BASE=sys.argv[1] if len(sys.argv)>1 else 'https://genova.genfity.my.id'
accounts=json.loads(pathlib.Path('private/accounts.json').read_text())
passed=0
def check(name,ok):
    global passed
    if not ok: raise AssertionError(name)
    passed+=1; print('PASS',name,flush=True)
def api(path,method='GET',body=None,token=None,content_type='application/json',raw=False,origin=None):
    headers={'Content-Type':content_type}
    if token: headers['Authorization']='Bearer '+token
    if origin: headers['Origin']=origin
    data=body if isinstance(body,bytes) else json.dumps(body).encode() if body is not None else None
    req=urllib.request.Request(BASE+path,data=data,headers=headers,method=method)
    try:
        with urllib.request.urlopen(req,timeout=15) as r: status=r.status; out=r.read()
    except urllib.error.HTTPError as e: status=e.code;out=e.read()
    if raw: return status,out
    try: parsed=json.loads(out)
    except ValueError: parsed={}
    return status,parsed.get('data'),parsed.get('error',{}),parsed
def call(path,method='GET',body=None,token=None,expected=200,**kw):
    result=api('/api/v3/'+path,method,body,token,**kw)
    if result[0]!=expected: raise AssertionError(f'{method} {path}: HTTP {result[0]} expected {expected}; code={result[2]}')
    return result[1]
def upload(sid,token,name,content):
    boundary=uuid.uuid4().hex
    body=(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: application/octet-stream\r\n\r\n').encode()+content+f'\r\n--{boundary}--\r\n'.encode()
    return api('/api/v3/sessions/'+sid+'/documents','POST',body,token,content_type='multipart/form-data; boundary='+boundary)
def wait_doc(sid,token,docid):
    for _ in range(45):
        docs=call('sessions/'+sid+'/documents',token=token)
        for doc in docs:
            if doc['id']==docid and doc['status'] in ('ready','failed'): return doc
        time.sleep(1)
    raise AssertionError('Document worker timeout')
def login(a):
    return call('auth/login','POST',{'client':'extension','email':a['email'],'password':a['password']})
check('Health endpoint',api('/api/health')[0]==200)
check('Workspace served',api('/workspace',raw=True)[0]==200)
check('Unauthenticated sessions rejected',api('/api/v3/sessions')[0]==401)
check('Legacy billing API disabled',api('/api/customer/genovaai/balance')[0]==410)
check('Legacy AI gateway disabled',api('/api/gateway/ask','POST',{})[0]==410)
admin,A,B=[login(a) for a in accounts]
at,bt,ct=[x['accessToken'] for x in (admin,A,B)]
check('Super admin login',admin['user']['role']=='super_admin')
check('Regular user logins',A['user']['role']=='customer' and B['user']['role']=='customer')
check('Admin overview allowed',call('admin/overview',token=at)['users']>=3)
check('Customer cannot access administration',api('/api/v3/admin/overview',token=bt)[0]==403)
check('Provider absent by default',call('provider',token=bt) is None)
check('Server mock provider disabled',api('/api/v3/provider/test','POST',{'baseUrl':'https://mock.genova.invalid/v1','apiKey':'mock-test-key','model':'mock-study-model'},bt)[0]==502)
check('SSRF local URL rejected',api('/api/v3/provider/test','POST',{'baseUrl':'https://127.0.0.1/v1','apiKey':'dummy','model':'x'},bt)[0]==400 or api('/api/v3/provider/test','POST',{'baseUrl':'https://127.0.0.1/v1','apiKey':'dummy','model':'x'},bt)[0]==502)
s1=call('sessions','POST',{'name':'Staging UAT Warehouse'},bt,201)['id']
s2=call('sessions','POST',{'name':'Staging UAT Network'},bt,201)['id']
s3=call('sessions','POST',{'name':'Staging UAT Other User'},ct,201)['id']
try:
    check('Session list isolated',s1 in [s['id'] for s in call('sessions',token=bt)] and s1 not in [s['id'] for s in call('sessions',token=ct)])
    check('Cross-user GET blocked',api('/api/v3/sessions/'+s1,token=ct)[0]==404)
    check('Cross-user PATCH blocked',api('/api/v3/sessions/'+s1,'PATCH',{'name':'Unauthorized'},ct)[0]==404)
    check('Cross-user archive blocked',api('/api/v3/sessions/'+s1,'DELETE',token=ct)[0]==404)
    content=b'# Data Warehouse\nA fact table stores measures and foreign keys. UAT_PRIVATE_ALPHA'
    status,doc,_,_=upload(s1,bt,'warehouse.md',content)
    check('Actual multipart upload queued',status==202)
    did=doc['id']; processed=wait_doc(s1,bt,did)
    check('Document worker processed file',processed['status']=='ready')
    skills=call('sessions/'+s1+'/skills',token=bt)
    check('Skill generated',len(skills)==1)
    detail=call('sessions/'+s1+'/skills/'+skills[0]['id'],token=bt)
    check('Skill provenance preserved','UAT_PRIVATE_ALPHA' in detail['markdown'])
    check('Same-user other session has no skills',call('sessions/'+s2+'/skills',token=bt)==[])
    check('Cross-user skill denied',api('/api/v3/sessions/'+s1+'/skills/'+skills[0]['id'],token=ct)[0]==404)
    check('Cross-session skill denied',api('/api/v3/sessions/'+s2+'/skills/'+skills[0]['id'],token=bt)[0]==404)
    check('Duplicate upload idempotent',upload(s1,bt,'duplicate.md',content)[1]['id']==did)
    check('Original downloaded exactly',api('/api/v3/sessions/'+s1+'/documents/'+did+'/download',token=bt,raw=True)==(200,content))
    check('Cross-user download denied',api('/api/v3/sessions/'+s1+'/documents/'+did+'/download',token=ct)[0]==404)
    check('Cross-session document deletion denied',api('/api/v3/sessions/'+s2+'/documents/'+did,'DELETE',token=bt)[0]==404)
    check('Ask without provider fails explicitly',api('/api/v3/sessions/'+s1+'/requests','POST',{'question':'What is a fact table?','idempotencyKey':str(uuid.uuid4())},bt)[0]==409)
    check('Invalid file rejected',upload(s1,bt,'broken.pdf',b'fake pdf')[0]==415)
    status,blank,_,_=upload(s2,bt,'empty.txt',b'   ')
    check('Empty document queued for validation',status==202)
    failed=wait_doc(s2,bt,blank['id'])
    check('Extraction failure exposed',failed['status']=='failed' and failed['errorCode']=='NO_TEXT_OCR_REQUIRED')
    check('Document retry accepted',api('/api/v3/sessions/'+s2+'/documents/'+blank['id']+'/retry','POST',{},bt)[0]==202)
    check('Retry remains explicit failure',wait_doc(s2,bt,blank['id'])['status']=='failed')
    call('sessions/'+s1+'/documents/'+did,'DELETE',token=bt)
    check('Document and skills removed',call('sessions/'+s1+'/skills',token=bt)==[])
    old=A['refreshToken']
    renewed=call('auth/refresh','POST',{'client':'extension','refreshToken':old})
    bt=renewed['accessToken']
    check('Refresh token rotated',renewed['refreshToken']!=old)
    check('Old refresh denied',api('/api/v3/auth/refresh','POST',{'client':'extension','refreshToken':old})[0]==401)
finally:
    for sid,t in [(s1,bt),(s2,bt),(s3,ct)]:
        try: call('sessions/'+sid,'DELETE',token=t)
        except Exception: pass
check('Archived session unavailable',api('/api/v3/sessions/'+s1,token=bt)[0]==404)
call('auth/logout','POST',{},bt)
check('Logged out token rejected',api('/api/v3/sessions',token=bt)[0]==401)
call('auth/logout','POST',{},ct);call('auth/logout','POST',{},at)
print('STAGING HTTP CHECKS PASSED:',passed)
