# -*- coding: utf-8 -*-
import io

path = r'D:\dev\projects\LoRaChat\tools\release-tool.py'
with io.open(path, 'r', encoding='utf-8') as f:
    c = f.read()

# 1) 加常量（GH/GIT/项目目录）
m1 = 'if \'--test\' in sys.argv:'
a1 = '''GH = 'D:/dev/gh/bin/gh.exe'
GIT = 'D:/dev/mingit/cmd/git.exe'
PROJECT = 'D:/dev/projects/LoRaChat'
REPO = '20Sunday15/LoRaChat'


def publish_to_github(p, vc, vn, note):
    """一键发布：上传 GitHub Release + 更新 version.json + 推仓库（App 端靠 jsDelivr 读 version.json）"""
    tag = 'v' + vn
    name = 'LoRaChat-v' + vn + ('.ipa' if p.lower().endswith('.ipa') else '.apk')
    staged = os.path.join(PROJECT, 'apk', name)
    os.makedirs(os.path.dirname(staged), exist_ok=True)
    shutil.copy2(p, staged)
    url = 'https://github.com/' + REPO + '/releases/download/' + tag + '/' + name
    msg = []
    r1 = subprocess.run([GH, 'release', 'create', tag, staged, '--title', 'LoRaChat ' + tag, '--notes', note],
                        cwd=PROJECT, capture_output=True, text=True, timeout=300)
    msg.append('release: ' + (r1.stdout.strip().splitlines()[-1] if r1.stdout.strip() else r1.stderr.strip()))
    info = {'versionCode': int(vc) if str(vc).isdigit() else 0, 'versionName': vn, 'note': note}
    if p.lower().endswith('.ipa'):
        info['ipaUrl'] = url
    else:
        info['apkUrl'] = url
    with io.open(os.path.join(PROJECT, 'version.json'), 'w', encoding='utf-8') as f:
        json.dump(info, f, ensure_ascii=False, indent=2)
    r2 = subprocess.run([GIT, 'add', 'version.json'], cwd=PROJECT, capture_output=True, text=True, timeout=60)
    r3 = subprocess.run([GIT, 'commit', '-m', 'release ' + tag], cwd=PROJECT, capture_output=True, text=True, timeout=60)
    r4 = subprocess.run([GIT, 'push'], cwd=PROJECT, capture_output=True, text=True, timeout=300)
    msg.append('git: ' + (r4.stdout.strip().splitlines()[-1] if r4.stdout.strip() else r4.stderr.strip()))
    return url, '\n'.join(msg)


if '--test' in sys.argv:'''
if m1 in c:
    c = c.replace(m1, a1, 1); print('constants+publish added')
else:
    print('m1 NOT FOUND')

# 2) GUI 加"发布到 GitHub"按钮（在"生成发布包"按钮后）
m2 = """        tk.Button(root, text='生成发布包', command=self.do_release, bg='#2f6fe0', fg='white',
                  font=('微软雅黑', 12, 'bold'), padx=20, pady=6).pack(pady=10)"""
a2 = """        tk.Button(root, text='生成发布包', command=self.do_release, bg='#2f6fe0', fg='white',
                  font=('微软雅黑', 12, 'bold'), padx=20, pady=6).pack(pady=10)

        tk.Button(root, text='一键发布到 GitHub（App 自动弹更新）', command=self.do_publish, bg='#188a3c', fg='white',
                  font=('微软雅黑', 12, 'bold'), padx=20, pady=6).pack(pady=4)"""
if m2 in c:
    c = c.replace(m2, a2, 1); print('publish button added')
else:
    print('m2 NOT FOUND')

# 3) 加 do_publish 方法（在 do_release 方法后）
m3 = """    def log(self, text):"""
a3 = """    def do_publish(self):
        p = self.path_var.get()
        if not p or not os.path.isfile(p):
            messagebox.showwarning('提示', '先选一个 APK 或 IPA 文件')
            return
        vc = self.vc_var.get().strip()
        vn = self.vn_var.get().strip()
        note = self.note_var.get('1.0', 'end').strip()
        if not vc.isdigit() or int(vc) <= 0:
            messagebox.showwarning('提示', '版本号要是正整数（每次发布 +1）')
            return
        if not note:
            messagebox.showwarning('提示', '写一句更新说明，App 弹窗会显示它')
            return
        self.log('正在发布到 GitHub ...')
        try:
            url, detail = publish_to_github(p, vc, vn, note)
            self.log('发布完成！')
            self.log('下载地址：' + url)
            self.log('App 端联网后（jsDelivr 缓存约 1-2 分钟）就会弹更新公告。')
            messagebox.showinfo('发布完成', '已发布 v' + vn + chr(10) + 'App 端稍后自动弹更新')
        except Exception as e:
            self.log('发布失败：' + str(e))
            messagebox.showerror('发布失败', str(e))

    def log(self, text):"""
if m3 in c:
    c = c.replace(m3, a3, 1); print('do_publish added')
else:
    print('m3 NOT FOUND')

with io.open(path, 'w', encoding='utf-8') as f:
    f.write(c)
print('done')
