# -*- coding: utf-8 -*-
"""
LoRaChat 发布器 —— 管理端终端（支持安卓 APK + 苹果 IPA）
选一个 APK 或 IPA + 填一句更新说明 → 一键生成发布包（安装包 + version.json）。
App 端联网读到 version.json 就会弹「发现新版本」公告。

用法：双击运行（需要 Python），或打包成 exe。
"""
import glob
import json
import os
import plistlib
import re
import shutil
import subprocess
import sys
import zipfile
import tkinter as tk
from tkinter import filedialog, messagebox, scrolledtext


def find_aapt2():
    """自动找 aapt2（常见 Android SDK 位置），找不到返回空串"""
    for base in ['D:/dev/android-sdk/build-tools', os.path.expanduser('~/AppData/Local/Android/Sdk/build-tools'), 'C:/Android/build-tools']:
        try:
            hits = sorted(glob.glob(base + '/*/aapt2.exe'))
            if hits:
                return hits[-1]
        except Exception:
            pass
    return ''


def read_apk_version(apk_path):
    """用 aapt2 读 APK 的 versionName / versionCode"""
    aapt2 = find_aapt2()
    if not aapt2:
        return '', ''
    try:
        out = subprocess.run([aapt2, 'dump', 'badging', apk_path],
                             capture_output=True, text=True, timeout=30)
        txt = out.stdout + out.stderr
        m1 = re.search(r"versionName='([^']+)'", txt)
        m2 = re.search(r"versionCode='([^']+)'", txt)
        return (m1.group(1) if m1 else ''), (m2.group(1) if m2 else '')
    except Exception:
        return '', ''


def read_ipa_version(ipa_path):
    """读 IPA 里 Payload/*.app/Info.plist 的版本号"""
    try:
        with zipfile.ZipFile(ipa_path) as z:
            names = [n for n in z.namelist() if n.startswith('Payload/') and n.endswith('.app/Info.plist')]
            if not names:
                return '', ''
            data = z.read(names[0])
            plist = plistlib.loads(data)
            vn = str(plist.get('CFBundleShortVersionString', '') or '')
            vc = str(plist.get('CFBundleVersion', '') or '')
            return vn, vc
    except Exception:
        return '', ''


def read_version(path):
    """按文件类型读版本：APK 用 aapt2，IPA 解包读 Info.plist"""
    low = path.lower()
    if low.endswith('.apk'):
        return read_apk_version(path)
    if low.endswith('.ipa'):
        return read_ipa_version(path)
    return '', ''


def generate_release(path, version_code, version_name, note, url, out_dir):
    """生成发布包：改名安装包 + version.json（安卓 apkUrl / 苹果 ipaUrl）"""
    os.makedirs(out_dir, exist_ok=True)
    is_ipa = path.lower().endswith('.ipa')
    ext = 'ipa' if is_ipa else 'apk'
    dst = os.path.join(out_dir, 'LoRaChat-v' + (version_name or 'x') + '.' + ext)
    shutil.copy2(path, dst)
    info = {
        'versionCode': int(version_code) if str(version_code).isdigit() else 0,
        'versionName': version_name,
        'note': note,
    }
    if is_ipa:
        info['ipaUrl'] = url
    else:
        info['apkUrl'] = url
    with open(os.path.join(out_dir, 'version.json'), 'w', encoding='utf-8') as f:
        json.dump(info, f, ensure_ascii=False, indent=2)
    return dst, json.dumps(info, ensure_ascii=False, indent=2)


GH = 'D:/dev/gh/bin/gh.exe'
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


if '--test' in sys.argv:
    apk = sys.argv[sys.argv.index('--test') + 1] if len(sys.argv) > sys.argv.index('--test') + 1 else ''
    if not apk or not os.path.isfile(apk):
        print('需要传入安装包路径')
        sys.exit(1)
    vn, vc = read_version(apk)
    print('versionName:', vn)
    print('versionCode:', vc)
    out = os.path.join(os.path.dirname(apk), '发布包')
    dst, js = generate_release(apk, vc, vn, '测试更新说明', '', out)
    print('发布包:', dst)
    print('version.json:', js)
    sys.exit(0)


class App:
    def __init__(self, root):
        self.root = root
        root.title('LoRaChat 发布器（安卓 + 苹果）')
        root.geometry('540x600')

        tk.Label(root, text='LoRaChat 发布器', font=('微软雅黑', 16, 'bold')).pack(pady=(14, 2))
        tk.Label(root, text='选 APK 或 IPA → 填说明 → 生成发布包', fg='#666').pack(pady=(0, 10))

        row1 = tk.Frame(root)
        row1.pack(fill='x', padx=16)
        tk.Button(row1, text='选择安装包', command=self.pick_file).pack(side='left')
        self.path_var = tk.StringVar()
        tk.Entry(row1, textvariable=self.path_var, state='readonly').pack(side='left', fill='x', expand=True, padx=8)

        f1 = tk.Frame(root)
        f1.pack(fill='x', padx=16, pady=8)
        tk.Label(f1, text='版本号(versionCode)').pack(side='left')
        self.vc_var = tk.StringVar()
        tk.Entry(f1, textvariable=self.vc_var, width=12).pack(side='left', padx=8)
        tk.Label(f1, text='版本名(versionName)').pack(side='left')
        self.vn_var = tk.StringVar()
        tk.Entry(f1, textvariable=self.vn_var, width=12).pack(side='left', padx=8)

        tk.Label(root, text='更新说明（会显示在 App 的更新弹窗里）').pack(anchor='w', padx=16)
        self.note_var = scrolledtext.ScrolledText(root, height=5)
        self.note_var.pack(fill='x', padx=16, pady=4)

        f2 = tk.Frame(root)
        f2.pack(fill='x', padx=16, pady=6)
        tk.Label(f2, text='下载地址').pack(side='left')
        self.url_var = tk.StringVar()
        tk.Entry(f2, textvariable=self.url_var).pack(side='left', fill='x', expand=True, padx=8)

        tk.Button(root, text='生成发布包', command=self.do_release, bg='#2f6fe0', fg='white',
                  font=('微软雅黑', 12, 'bold'), padx=20, pady=6).pack(pady=10)

        tk.Button(root, text='一键发布到 GitHub（App 自动弹更新）', command=self.do_publish, bg='#188a3c', fg='white',
                  font=('微软雅黑', 12, 'bold'), padx=20, pady=6).pack(pady=4)

        self.result_var = scrolledtext.ScrolledText(root, height=8, state='disabled')
        self.result_var.pack(fill='both', expand=True, padx=16, pady=(4, 14))

    def pick_file(self):
        p = filedialog.askopenfilename(filetypes=[('安装包', '*.apk *.ipa'), ('APK', '*.apk'), ('IPA', '*.ipa')])
        if not p:
            return
        self.path_var.set(p)
        vn, vc = read_version(p)
        if vn:
            self.vn_var.set(vn)
        if vc:
            self.vc_var.set(vc)
        kind = 'IPA(苹果)' if p.lower().endswith('.ipa') else 'APK(安卓)'
        self.log('已读取 ' + kind + '：版本名 ' + (vn or '?') + '，版本号 ' + (vc or '?'))

    def do_release(self):
        p = self.path_var.get()
        if not p or not os.path.isfile(p):
            messagebox.showwarning('提示', '先选一个 APK 或 IPA 文件')
            return
        vc = self.vc_var.get().strip()
        vn = self.vn_var.get().strip()
        note = self.note_var.get('1.0', 'end').strip()
        url = self.url_var.get().strip()
        if not vc.isdigit() or int(vc) <= 0:
            messagebox.showwarning('提示', '版本号要是正整数（每次发布 +1）')
            return
        if not note:
            messagebox.showwarning('提示', '写一句更新说明，App 弹窗会显示它')
            return
        out = os.path.join(os.path.dirname(p), '发布包')
        dst, js = generate_release(p, vc, vn, note, url, out)
        self.log('发布包已生成：')
        self.log(dst)
        self.log('version.json 内容：')
        self.log(js)
        self.log('')
        self.log('下一步：把「发布包」文件夹里的两个文件上传到托管，')
        self.log('version.json 放到 App 检查的那个地址，App 端就会弹更新。')
        messagebox.showinfo('完成', '发布包已生成：' + chr(10) + dst)

    def do_publish(self):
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

    def log(self, text):
        self.result_var.configure(state='normal')
        self.result_var.insert('end', text + chr(10))
        self.result_var.see('end')
        self.result_var.configure(state='disabled')


root = tk.Tk()
App(root)
root.mainloop()
