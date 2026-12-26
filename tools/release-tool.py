# -*- coding: utf-8 -*-
"""
LoRaChat 发布器 —— 管理端终端
选一个 APK + 填一句更新说明 → 一键生成发布包（APK + version.json）。
App 端（v1.9+）联网读到 version.json 就会弹「发现新版本」公告。
"""
import glob
import json
import os
import re
import shutil
import subprocess
import sys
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

# ---------- 核心逻辑 ----------

def read_apk_version(apk_path):
    """用 aapt2 读 APK 的 versionName / versionCode；没找到 aapt2 就返回空"""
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


def generate_release(apk_path, version_code, version_name, note, apk_url, out_dir):
    """生成发布包：out_dir 下放新 APK（改名）+ version.json"""
    os.makedirs(out_dir, exist_ok=True)
    apk_name = 'LoRaChat-v' + (version_name or 'x') + '.apk'
    dst_apk = os.path.join(out_dir, apk_name)
    shutil.copy2(apk_path, dst_apk)
    info = {
        'versionCode': int(version_code) if str(version_code).isdigit() else 0,
        'versionName': version_name,
        'note': note,
        'apkUrl': apk_url,
    }
    with open(os.path.join(out_dir, 'version.json'), 'w', encoding='utf-8') as f:
        json.dump(info, f, ensure_ascii=False, indent=2)
    return dst_apk, json.dumps(info, ensure_ascii=False, indent=2)


# ---------- 测试模式 ----------

if '--test' in sys.argv:
    apk = sys.argv[sys.argv.index('--test') + 1] if len(sys.argv) > sys.argv.index('--test') + 1 else ''
    if not apk or not os.path.isfile(apk):
        print('需要传入 APK 路径')
        sys.exit(1)
    vn, vc = read_apk_version(apk)
    print('versionName:', vn)
    print('versionCode:', vc)
    out = os.path.join(os.path.dirname(apk), '发布包')
    dst, js = generate_release(apk, vc, vn, '测试更新说明', '', out)
    print('发布包:', dst)
    print('version.json:', js)
    sys.exit(0)


# ---------- GUI ----------

class App:
    def __init__(self, root):
        self.root = root
        root.title('LoRaChat 发布器')
        root.geometry('520x580')

        tk.Label(root, text='LoRaChat 发布器', font=('微软雅黑', 16, 'bold')).pack(pady=(14, 2))
        tk.Label(root, text='选 APK → 填说明 → 生成发布包', fg='#666').pack(pady=(0, 10))

        row1 = tk.Frame(root)
        row1.pack(fill='x', padx=16)
        tk.Button(row1, text='选择 APK', command=self.pick_apk).pack(side='left')
        self.apk_var = tk.StringVar()
        tk.Entry(row1, textvariable=self.apk_var, state='readonly').pack(side='left', fill='x', expand=True, padx=8)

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
        tk.Label(f2, text='APK 下载地址').pack(side='left')
        self.url_var = tk.StringVar()
        tk.Entry(f2, textvariable=self.url_var).pack(side='left', fill='x', expand=True, padx=8)

        tk.Button(root, text='生成发布包', command=self.do_release, bg='#2f6fe0', fg='white',
                  font=('微软雅黑', 12, 'bold'), padx=20, pady=6).pack(pady=10)

        self.result_var = scrolledtext.ScrolledText(root, height=8, state='disabled')
        self.result_var.pack(fill='both', expand=True, padx=16, pady=(4, 14))

    def pick_apk(self):
        p = filedialog.askopenfilename(filetypes=[('APK', '*.apk')])
        if not p:
            return
        self.apk_var.set(p)
        vn, vc = read_apk_version(p)
        if vn:
            self.vn_var.set(vn)
        if vc:
            self.vc_var.set(vc)
        self.log('已读取 APK：版本名 ' + (vn or '?') + '，版本号 ' + (vc or '?'))

    def do_release(self):
        apk = self.apk_var.get()
        if not apk or not os.path.isfile(apk):
            messagebox.showwarning('提示', '先选一个 APK 文件')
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
        out = os.path.join(os.path.dirname(apk), '发布包')
        dst, js = generate_release(apk, vc, vn, note, url, out)
        self.log('发布包已生成：')
        self.log(dst)
        self.log('version.json 内容：')
        self.log(js)
        self.log('')
        self.log('下一步：把「发布包」文件夹里的两个文件上传到托管，')
        self.log('version.json 放到 App 检查的那个地址，App 端就会弹更新。')
        messagebox.showinfo('完成', '发布包已生成：' + chr(10) + dst)

    def log(self, text):
        self.result_var.configure(state='normal')
        self.result_var.insert('end', text + chr(10))
        self.result_var.see('end')
        self.result_var.configure(state='disabled')


root = tk.Tk()
App(root)
root.mainloop()
