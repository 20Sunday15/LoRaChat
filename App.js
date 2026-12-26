import { Buffer } from 'buffer';
if (typeof global.Buffer === 'undefined') global.Buffer = Buffer;

import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import {
  StyleSheet, Text, View, TextInput, TouchableOpacity, ScrollView, Alert, Modal, Image,
} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Network from 'expo-network';
import * as ImagePicker from 'expo-image-picker';
import { getMyCode, getMySalt } from './src/social/identity';
import { loadFriends, saveFriends, displayName } from './src/social/friends';
import { loadMessages, appendMessage } from './src/social/messages';
import { loadMoments, saveMoments } from './src/social/moments';
import { deriveSessionKey, sessionKeyToHex, sessionKeyFromHex } from './src/social/session';
import { encrypt, decrypt } from './src/crypto/cipher';
import { LanNode } from './src/radio/lan';
import { NetNode } from './src/radio/net';
import { prepareImage, ImgCollector } from './src/protocol/img';
import { useAudioRecorder, RecordingPresets, AudioModule, useAudioPlayer } from 'expo-audio';
import * as FileSystem from 'expo-file-system';
import { Linking } from 'react-native';
import { checkUpdate } from './src/update/checker';

export default function App() {
  const [myCode, setMyCode] = useState('');
  const [nickname, setNickname] = useState('');
  const mySaltRef = useRef('');

  const [tab, setTab] = useState('chat'); // chat | contacts | discover | me
  const [chatFriend, setChatFriend] = useState(null);
  const [msgs, setMsgs] = useState([]);
  const [chatInput, setChatInput] = useState('');

  const [friends, setFriends] = useState([]);
  const [moments, setMoments] = useState([]);

  const [useLan, setUseLan] = useState(false);
  const [netStatus, setNetStatus] = useState('连接中转中…');
  const [lanStatus, setLanStatus] = useState('局域网未用');
  const [myIp, setMyIp] = useState('');
  const [joinIp, setJoinIp] = useState('');
  const [peer, setPeer] = useState(null);
  const [pendingReq, setPendingReq] = useState(null);
  const [addCode, setAddCode] = useState('');
  const netRef = useRef(null);
  const lanRef = useRef(null);
  const imgCollectorRef = useRef(new ImgCollector());
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const voicePlayer = useAudioPlayer(null);
  const [recording, setRecording] = useState(false);

  // 好友详情弹窗
  const [detailFriend, setDetailFriend] = useState(null);
  const [remarkInput, setRemarkInput] = useState('');

  // 朋友圈
  const [momentInput, setMomentInput] = useState('');
  const [updateInfo, setUpdateInfo] = useState(null);

  useEffect(() => {
    checkUpdate().then((info) => { if (info) setUpdateInfo(info); });
    (async () => {
      const code = await getMyCode();
      setMyCode(code);
      mySaltRef.current = await getMySalt();
      try { const nick = await SecureStore.getItemAsync('lora-nickname'); if (nick) setNickname(nick); } catch {}
      setFriends(await loadFriends());
      setMoments(await loadMoments());

      const net = new NetNode();
      netRef.current = net;
      net.onStatus = (s) => setNetStatus(s);
      net.onMessage = (msg) => handleNetMessage(msg);
      net.connect(code);
    })();
  }, []);

  const changeNick = async (t) => {
    setNickname(t);
    try { await SecureStore.setItemAsync('lora-nickname', t); } catch {}
  };

  const sendNet = (code, msg) => netRef.current?.sendTo(code, msg);

  const updateFriend = (code, patch) => {
    setFriends((fs) => {
      const next = fs.map((f) => (f.code === code ? { ...f, ...patch } : f));
      saveFriends(next);
      return next;
    });
  };

  // ---- 消息处理 ----
  const handleNetMessage = (msg) => {
    if (msg.t === 'req') {
      setPendingReq({ from: msg.from, fromName: msg.fromName, salt: msg.salt });
    } else if (msg.t === 'accept') {
      addFriendLocal(msg.code, msg.name, msg.salt);
      setPendingReq(null);
    } else if (msg.t === 'reject') {
      setPendingReq(null);
      Alert.alert('对方拒绝了');
    } else if (msg.t === 'hello') {
      setPeer({ code: msg.code, name: msg.name, salt: msg.salt });
    } else if (msg.t === 'chat') {
      receiveChat(msg);
    } else if (msg.t === 'img') {
      receiveImg(msg);
    } else if (msg.t === 'voice') {
      receiveVoice(msg);
    } else if (msg.t === 'moment') {
      receiveMoment(msg);
    } else if (msg.t === 'moment-like') {
      receiveLike(msg);
    } else if (msg.t === 'moment-comment') {
      receiveComment(msg);
    }
  };

  const getFriendByCode = (code) => friends.find((f) => f.code === code);

  const receiveChat = async (msg) => {
    const f = getFriendByCode(msg.from);
    if (!f || f.blocked) return;
    try {
      const seed = sessionKeyFromHex(f.sessionKey);
      const text = decrypt(seed, msg.box.nonce, msg.box.ciphertext);
      await appendMessage(msg.from, { mine: false, text, ts: Date.now() });
      if (chatFriend && chatFriend.code === msg.from) {
        setMsgs((m) => [...m, { mine: false, text }]);
      } else {
        updateFriend(msg.from, { unread: (f.unread || 0) + 1 });
      }
    } catch {}
  };

  const receiveImg = (msg) => {
    const f = getFriendByCode(msg.from);
    if (!f || f.blocked) return;
    try {
      const fragment = {
        msgId: msg.imgId, dataShards: msg.dataShards, totalShards: msg.totalShards,
        shardIndex: msg.shardIndex, dataLength: msg.dataLength, payload: msg.payload,
      };
      const result = imgCollectorRef.current.add(msg.imgId, msg.nonce, fragment);
      if (result) {
        const seed = sessionKeyFromHex(f.sessionKey);
        const imgB64 = decrypt(seed, result.nonce, result.ciphertext);
        if (chatFriend && chatFriend.code === msg.from) {
          setMsgs((m) => [...m, { mine: false, type: 'img', img: imgB64 }]);
        } else {
          updateFriend(msg.from, { unread: (f.unread || 0) + 1 });
        }
      }
    } catch {}
  };

  // ---- 加好友 ----
  const sendFriendReqByCode = () => {
    const code = addCode.trim().toUpperCase();
    if (code.length !== 6) { Alert.alert('好友码是 6 位'); return; }
    if (code === myCode) { Alert.alert('这是你自己的码'); return; }
    sendNet(code, { t: 'req', from: myCode, fromName: nickname.trim() || '我', salt: mySaltRef.current });
    Alert.alert('已发送好友请求给 ' + code);
    setAddCode('');
  };

  const acceptReq = () => {
    if (!pendingReq) return;
    sendNet(pendingReq.from, { t: 'accept', code: myCode, name: nickname.trim() || '我', salt: mySaltRef.current });
    addFriendLocal(pendingReq.from, pendingReq.fromName, pendingReq.salt);
    setPendingReq(null);
  };

  const rejectReq = () => {
    if (!pendingReq) return;
    sendNet(pendingReq.from, { t: 'reject' });
    setPendingReq(null);
  };

  const addFriendLocal = async (code, name, salt) => {
    const key = deriveSessionKey(myCode, code, mySaltRef.current, salt);
    const friend = { code, name, sessionKey: sessionKeyToHex(key) };
    setFriends((fs) => {
      const next = fs.some((x) => x.code === code) ? fs.map((x) => (x.code === code ? { ...x, ...friend } : x)) : [...fs, friend];
      saveFriends(next);
      return next;
    });
    Alert.alert('已添加好友：' + name);
  };

  // ---- 局域网 ----
  const setupLan = (node) => {
    node.onPeerConnected = () => {
      setUseLan(true);
      setLanStatus('局域网已连上');
      node.send({ t: 'hello', code: myCode, name: nickname.trim() || '我', salt: mySaltRef.current });
    };
    node.onMessage = (msg) => handleNetMessage(msg);
    node.onClose = () => { setUseLan(false); setLanStatus('局域网断开'); };
  };
  const createConn = async () => {
    const node = new LanNode();
    lanRef.current = node;
    setupLan(node);
    await node.startServer();
    try { setMyIp(await Network.getIpAddressAsync() || ''); } catch {}
    setLanStatus('主机已开，把 IP 给对方');
  };
  const joinConn = async () => {
    const ip = joinIp.trim();
    if (!ip) { Alert.alert('先填对方 IP'); return; }
    const node = new LanNode();
    lanRef.current = node;
    setupLan(node);
    node.connect(ip);
    setLanStatus('连接中…');
  };

  // ---- 聊天 ----
  const openChat = async (f) => {
    setChatFriend(f);
    setMsgs(await loadMessages(f.code));
    updateFriend(f.code, { unread: 0 });
    setTab('chat');
  };

  const sendChat = async () => {
    const text = chatInput.trim();
    if (!text || !chatFriend) return;
    const seed = sessionKeyFromHex(chatFriend.sessionKey);
    const box = encrypt(seed, text);
    const msg = { t: 'chat', from: myCode, box: { nonce: box.nonce, ciphertext: box.ciphertext } };
    if (useLan) lanRef.current?.send(msg);
    else sendNet(chatFriend.code, msg);
    await appendMessage(chatFriend.code, { mine: true, text, ts: Date.now() });
    setMsgs((m) => [...m, { mine: true, text }]);
    setChatInput('');
  };

  const sendImg = async () => {
    if (!chatFriend) return;
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: 'images',
        quality: 0.25,
        base64: true,
      });
      if (res.canceled || !res.assets || !res.assets[0].base64) return;
      const imgB64 = res.assets[0].base64;
      const seed = sessionKeyFromHex(chatFriend.sessionKey);
      const prepared = prepareImage(seed, imgB64, 2);
      prepared.frags.forEach((fr) => {
        const msg = {
          t: 'img', from: myCode, imgId: prepared.imgId, nonce: prepared.nonce,
          dataShards: fr.dataShards, totalShards: fr.totalShards,
          shardIndex: fr.shardIndex, dataLength: fr.dataLength, payload: fr.payload,
        };
        if (useLan) lanRef.current?.send(msg);
        else sendNet(chatFriend.code, msg);
      });
      setMsgs((m) => [...m, { mine: true, type: 'img', img: imgB64 }]);
    } catch (e) {
      Alert.alert('发图片失败，再试一次');
    }
  };

  // ---- 语音 ----
  const startRecord = async () => {
    try {
      const perm = await AudioModule.requestRecordingPermissionsAsync();
      if (!perm.granted) { Alert.alert('需要麦克风权限'); return; }
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      setRecording(true);
    } catch { Alert.alert('录音没准备好'); }
  };

  const stopAndSendVoice = async () => {
    if (!recording) return;
    setRecording(false);
    try {
      await audioRecorder.stop();
      const uri = audioRecorder.uri;
      if (!uri || !chatFriend) return;
      const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
      const seed = sessionKeyFromHex(chatFriend.sessionKey);
      const prepared = prepareImage(seed, b64, 2);
      prepared.frags.forEach((fr) => {
        const msg = { t: 'voice', from: myCode, imgId: prepared.imgId, nonce: prepared.nonce, dataShards: fr.dataShards, totalShards: fr.totalShards, shardIndex: fr.shardIndex, dataLength: fr.dataLength, payload: fr.payload };
        if (useLan) lanRef.current?.send(msg); else sendNet(chatFriend.code, msg);
      });
      setMsgs((m) => [...m, { mine: true, type: 'voice', voice: b64 }]);
    } catch {}
  };

  const playVoice = async (b64) => {
    try {
      const fileUri = FileSystem.cacheDirectory + 'voice-' + Date.now() + '.m4a';
      await FileSystem.writeAsStringAsync(fileUri, b64, { encoding: FileSystem.EncodingType.Base64 });
      voicePlayer.replace({ uri: fileUri });
      voicePlayer.play();
    } catch {}
  };

  const receiveVoice = (msg) => {
    const f = getFriendByCode(msg.from);
    if (!f || f.blocked) return;
    try {
      const fragment = { msgId: msg.imgId, dataShards: msg.dataShards, totalShards: msg.totalShards, shardIndex: msg.shardIndex, dataLength: msg.dataLength, payload: msg.payload };
      const result = imgCollectorRef.current.add(msg.imgId, msg.nonce, fragment);
      if (result) {
        const seed = sessionKeyFromHex(f.sessionKey);
        const b64 = decrypt(seed, result.nonce, result.ciphertext);
        if (chatFriend && chatFriend.code === msg.from) {
          setMsgs((m) => [...m, { mine: false, type: 'voice', voice: b64 }]);
        } else {
          updateFriend(msg.from, { unread: (f.unread || 0) + 1 });
        }
      }
    } catch {}
  };

  // ---- 好友操作（备注/置顶/拉黑/删除） ----
  const openDetail = (f) => {
    setDetailFriend(f);
    setRemarkInput(f.remark || '');
  };
  const saveRemark = async () => {
    if (!detailFriend) return;
    updateFriend(detailFriend.code, { remark: remarkInput.trim() });
    setDetailFriend(null);
  };
  const togglePinned = () => {
    if (!detailFriend) return;
    updateFriend(detailFriend.code, { pinned: !detailFriend.pinned });
    setDetailFriend({ ...detailFriend, pinned: !detailFriend.pinned });
  };
  const toggleBlocked = () => {
    if (!detailFriend) return;
    const blocked = !detailFriend.blocked;
    updateFriend(detailFriend.code, { blocked });
    setDetailFriend({ ...detailFriend, blocked });
    Alert.alert(blocked ? '已拉黑' : '已解除拉黑');
  };
  const deleteFriend = () => {
    if (!detailFriend) return;
    Alert.alert('删除好友', '确定删除 ' + displayName(detailFriend) + '？', [
      { text: '取消', style: 'cancel' },
      { text: '删除', style: 'destructive', onPress: () => {
        setFriends((fs) => { const next = fs.filter((x) => x.code !== detailFriend.code); saveFriends(next); return next; });
        setDetailFriend(null);
      } },
    ]);
  };

  // ---- 朋友圈 ----
  const postMoment = async () => {
    const text = momentInput.trim();
    if (!text) { Alert.alert('写点内容'); return; }
    const momentId = myCode + '-' + Date.now();
    const m = { id: momentId, authorCode: myCode, authorName: nickname.trim() || '我', text, ts: Date.now(), mine: true, likes: [], comments: [] };
    setMoments((prev) => { const next = [m, ...prev]; saveMoments(next); return next; });
    setMomentInput('');
    // 广播给所有好友（各自用双方会话密钥加密）
    friends.forEach((f) => {
      if (f.blocked) return;
      const seed = sessionKeyFromHex(f.sessionKey);
      const box = encrypt(seed, text);
      sendNet(f.code, { t: 'moment', from: myCode, authorName: nickname.trim() || '我', momentId, box: { nonce: box.nonce, ciphertext: box.ciphertext } });
    });
  };

  const receiveMoment = (msg) => {
    const f = getFriendByCode(msg.from);
    if (!f || f.blocked) return;
    try {
      const seed = sessionKeyFromHex(f.sessionKey);
      const text = decrypt(seed, msg.box.nonce, msg.box.ciphertext);
      const m = { id: msg.momentId, authorCode: msg.from, authorName: msg.authorName, text, ts: Date.now(), mine: false, likes: [], comments: [] };
      setMoments((prev) => { const next = [m, ...prev.filter((x) => x.id !== msg.momentId)]; saveMoments(next); return next; });
    } catch {}
  };

  const likeMoment = (m) => {
    const myName = nickname.trim() || '我';
    setMoments((prev) => { const next = prev.map((x) => x.id === m.id ? { ...x, likes: x.likes.includes(myName) ? x.likes : [...x.likes, myName] } : x); saveMoments(next); return next; });
    if (!m.mine) {
      const f = getFriendByCode(m.authorCode);
      if (f) sendNet(f.code, { t: 'moment-like', from: myCode, fromName: myName, momentId: m.id });
    }
  };
  const receiveLike = (msg) => {
    setMoments((prev) => { const next = prev.map((x) => x.id === msg.momentId ? { ...x, likes: x.likes.includes(msg.fromName) ? x.likes : [...x.likes, msg.fromName] } : x); saveMoments(next); return next; });
  };
  const receiveComment = (msg) => {
    const f = getFriendByCode(msg.from);
    if (!f) return;
    try {
      const seed = sessionKeyFromHex(f.sessionKey);
      const text = decrypt(seed, msg.box.nonce, msg.box.ciphertext);
      setMoments((prev) => {
        const next = prev.map((x) => x.id === msg.momentId ? { ...x, comments: [...(x.comments || []), { name: msg.fromName, text }] } : x);
        saveMoments(next);
        return next;
      });
    } catch {}
  };

  const [commentTarget, setCommentTarget] = useState(null);
  const [commentInput, setCommentInput] = useState('');

  const sendComment = (m) => {
    const text = commentInput.trim();
    if (!text) return;
    const myName = nickname.trim() || '我';
    setMoments((prev) => {
      const next = prev.map((x) => x.id === m.id ? { ...x, comments: [...(x.comments || []), { name: myName, text }] } : x);
      saveMoments(next);
      return next;
    });
    if (!m.mine) {
      const f = getFriendByCode(m.authorCode);
      if (f) {
        const seed = sessionKeyFromHex(f.sessionKey);
        const box = encrypt(seed, text);
        sendNet(f.code, { t: 'moment-comment', from: myCode, fromName: myName, momentId: m.id, box: { nonce: box.nonce, ciphertext: box.ciphertext } });
      }
    }
    setCommentInput('');
    setCommentTarget(null);
  };

  // ---- 排序好友（置顶优先，按名字） ----
  const sortedFriends = [...friends].sort((a, b) => {
    if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
    return displayName(a).localeCompare(displayName(b));
  });

  // ============ 渲染 ============
  const TABS = [
    { key: 'chat', label: 'LoRaChat' },
    { key: 'contacts', label: '通讯录' },
    { key: 'discover', label: '发现' },
    { key: 'me', label: '我' },
  ];
  const TITLES = { chat: 'LoRaChat', contacts: '通讯录', discover: '发现', me: '我' };

  let content = null;
  if (tab === 'chat') {
    content = (
      <ScrollView style={styles.list}>
        {sortedFriends.length === 0 && <Text style={styles.empty}>还没有好友，去「通讯录」添加</Text>}
        {sortedFriends.map((f) => (
          <TouchableOpacity key={f.code} style={styles.friendRow} onPress={() => openChat(f)}>
            <Text style={[styles.friendName, f.blocked && { color: '#bbb' }]}>
              {f.pinned ? '📌 ' : ''}{displayName(f)}{f.blocked ? '（已拉黑）' : ''}
            </Text>
            {f.unread > 0 && <Text style={styles.badge}>{f.unread}</Text>}
          </TouchableOpacity>
        ))}
      </ScrollView>
    );
  } else if (tab === 'contacts') {
    content = (
      <ScrollView style={styles.list}>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>添加好友</Text>
          <View style={styles.row}>
            <TextInput style={styles.ipInput} value={addCode} onChangeText={(t) => setAddCode(t.toUpperCase())} placeholder="输入对方 6 位好友码" placeholderTextColor="#9aa3b2" autoCapitalize="characters" />
            <TouchableOpacity style={styles.btn} onPress={sendFriendReqByCode}><Text style={styles.btnText}>加好友</Text></TouchableOpacity>
          </View>
          {pendingReq && (
            <View style={styles.peerBox}>
              <Text style={styles.peerText}>{pendingReq.fromName}（{pendingReq.from}）请求加你为好友</Text>
              <View style={styles.row}>
                <TouchableOpacity style={styles.btn} onPress={acceptReq}><Text style={styles.btnText}>同意</Text></TouchableOpacity>
                <TouchableOpacity style={styles.btnGhost} onPress={rejectReq}><Text style={styles.btnGhostText}>拒绝</Text></TouchableOpacity>
              </View>
            </View>
          )}
        </View>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>好友（{friends.length}）</Text>
          {friends.length === 0 && <Text style={styles.empty}>还没有好友。把你的好友码给对方、或输入对方码加好友。</Text>}
          {sortedFriends.map((f) => (
            <View key={f.code} style={styles.friendRow}>
              <TouchableOpacity style={{ flex: 1 }} onPress={() => openChat(f)}>
                <Text style={styles.friendName}>{displayName(f)}</Text>
                <Text style={styles.friendCode}>{f.code}{f.blocked ? ' · 已拉黑' : ''}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => openDetail(f)}><Text style={styles.more}>⋯</Text></TouchableOpacity>
            </View>
          ))}
        </View>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>无网应急（同一 WiFi）</Text>
          <View style={styles.row}>
            <TouchableOpacity style={styles.btnGhost} onPress={createConn}><Text style={styles.btnGhostText}>创建连接</Text></TouchableOpacity>
            <TouchableOpacity style={styles.btnGhost} onPress={joinConn}><Text style={styles.btnGhostText}>加入连接</Text></TouchableOpacity>
          </View>
          {myIp ? <Text style={styles.ip}>我的 IP：{myIp}</Text> : null}
          <TextInput style={[styles.ipInput, { marginTop: 8 }]} value={joinIp} onChangeText={setJoinIp} placeholder="对方 IP（加入时填）" placeholderTextColor="#9aa3b2" />
          <Text style={styles.conn}>{lanStatus}</Text>
          {peer && (
            <View style={styles.peerBox}>
              <Text style={styles.peerText}>对方：{peer.name}（{peer.code}）</Text>
              <TouchableOpacity style={styles.btn} onPress={() => { lanRef.current?.send({ t: 'req', from: myCode, fromName: nickname.trim() || '我', salt: mySaltRef.current }); Alert.alert('已发送好友请求'); }}>
                <Text style={styles.btnText}>添加为好友</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </ScrollView>
    );
  } else if (tab === 'discover') {
    content = (
      <ScrollView style={styles.list}>
        <View style={styles.card}>
          <TextInput style={styles.ipInput} value={momentInput} onChangeText={setMomentInput} placeholder="这一刻的想法…" placeholderTextColor="#9aa3b2" multiline />
          <TouchableOpacity style={[styles.btn, { marginTop: 8, alignSelf: 'flex-end' }]} onPress={postMoment}><Text style={styles.btnText}>发表</Text></TouchableOpacity>
        </View>
        {moments.length === 0 && <Text style={styles.empty}>还没有动态。发一条，好友都能看到。</Text>}
        {moments.map((m) => (
          <View key={m.id} style={styles.card}>
            <Text style={styles.momentAuthor}>{m.authorName}</Text>
            <Text style={styles.momentText}>{m.text}</Text>
            <View style={styles.row}>
              <TouchableOpacity onPress={() => likeMoment(m)}><Text style={styles.like}>👍 {m.likes.length > 0 ? m.likes.length : ''}</Text></TouchableOpacity>
              <TouchableOpacity onPress={() => { setCommentTarget(commentTarget === m.id ? null : m.id); setCommentInput(''); }}>
                <Text style={styles.like}>💬 评论</Text>
              </TouchableOpacity>
              {m.likes.length > 0 && <Text style={styles.likeNames}>{m.likes.join('、')}</Text>}
            </View>
            {(m.comments || []).map((cm, ci) => (
              <Text key={ci} style={styles.comment}><Text style={styles.commentName}>{cm.name}：</Text>{cm.text}</Text>
            ))}
            {commentTarget === m.id && (
              <View style={styles.row}>
                <TextInput style={styles.ipInput} value={commentInput} onChangeText={setCommentInput} placeholder="写评论…" placeholderTextColor="#9aa3b2" />
                <TouchableOpacity style={styles.btn} onPress={() => sendComment(m)}><Text style={styles.btnText}>发送</Text></TouchableOpacity>
              </View>
            )}
          </View>
        ))}
      </ScrollView>
    );
  } else {
    content = (
      <ScrollView style={styles.list}>
        <View style={styles.meHeader}>
          <View style={styles.avatar}><Text style={styles.avatarText}>{(nickname || '我').slice(0, 1)}</Text></View>
          <Text style={styles.meName}>{nickname || '未设昵称'}</Text>
          <Text style={styles.meCode}>好友码：{myCode || '…'}</Text>
        </View>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>我的昵称</Text>
          <TextInput style={styles.ipInput} value={nickname} onChangeText={changeNick} placeholder="给自己起个名" placeholderTextColor="#9aa3b2" />
        </View>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>连接状态</Text>
          <Text style={styles.conn}>{useLan ? lanStatus : netStatus}</Text>
          <Text style={styles.conn}>把你的好友码告诉朋友，就能加上好友。</Text>
        </View>
      </ScrollView>
    );
  }

  if (chatFriend) {
    return (
      <View style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => setChatFriend(null)}>
            <Text style={styles.back}>‹ 返回</Text>
          </TouchableOpacity>
          <Text style={styles.title}>{displayName(chatFriend)}</Text>
        </View>
        <ScrollView style={styles.list} contentContainerStyle={{ paddingBottom: 16 }}>
          {msgs.length === 0 && <Text style={styles.empty}>开始聊天吧（端到端加密）</Text>}
          {msgs.map((m, i) => (
            <View key={i} style={m.mine ? styles.msgMine : styles.msgOther}>
              <View style={m.mine ? styles.bubbleMine : styles.bubbleOther}>
                {m.type === 'img' ? (
                  <Image source={{ uri: 'data:image/jpeg;base64,' + m.img }} style={styles.imgMsg} resizeMode="cover" />
                ) : m.type === 'voice' ? (
                  <TouchableOpacity onPress={() => playVoice(m.voice)}>
                    <Text style={m.mine ? styles.textMine : styles.textOther}>🔊 语音（点我播放）</Text>
                  </TouchableOpacity>
                ) : (
                  <Text style={m.mine ? styles.textMine : styles.textOther}>{m.text}</Text>
                )}
              </View>
            </View>
          ))}
        </ScrollView>
        <View style={styles.inputRow}>
          <TouchableOpacity style={styles.imgBtn} onPress={sendImg}><Text style={styles.imgBtnText}>📷</Text></TouchableOpacity>
          <TouchableOpacity style={styles.imgBtn} onPressIn={startRecord} onPressOut={stopAndSendVoice}>
            <Text style={styles.imgBtnText}>{recording ? '🔴' : '🎤'}</Text>
          </TouchableOpacity>
          <TextInput style={styles.input} value={chatInput} onChangeText={setChatInput} placeholder="输入消息" placeholderTextColor="#9aa3b2" />
          <TouchableOpacity style={styles.btn} onPress={sendChat}><Text style={styles.btnText}>发送</Text></TouchableOpacity>
        </View>
        <StatusBar style="light" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>{TITLES[tab]}</Text>
        {tab === 'me' && <Text style={styles.sub}>{useLan ? lanStatus : netStatus}</Text>}
      </View>
      {content}
      <View style={styles.tabbar}>
        {TABS.map((t) => {
          const unread = friends.reduce((s, f) => s + (f.unread || 0), 0);
          const label = (t.key === 'chat' && unread > 0) ? (t.label + '(' + unread + ')') : t.label;
          return (
            <TouchableOpacity key={t.key} style={styles.tabItem} onPress={() => { setTab(t.key); if (t.key !== 'chat') setChatFriend(null); }}>
              <Text style={[styles.tabLabel, tab === t.key && styles.tabActive]}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* 好友详情弹窗 */}
      <Modal visible={!!detailFriend} transparent animationType="slide" onRequestClose={() => setDetailFriend(null)}>
        <View style={styles.modalMask}>
          <View style={styles.modal}>
            {detailFriend && (
              <View>
                <Text style={styles.modalTitle}>{displayName(detailFriend)}</Text>
                <Text style={styles.conn}>好友码 {detailFriend.code}</Text>
                <Text style={styles.modalLabel}>备注名</Text>
                <TextInput style={styles.ipInput} value={remarkInput} onChangeText={setRemarkInput} placeholder="给他起个备注" placeholderTextColor="#9aa3b2" />
                <TouchableOpacity style={[styles.btn, { marginTop: 12 }]} onPress={saveRemark}><Text style={styles.btnText}>保存备注</Text></TouchableOpacity>
                <View style={styles.row}>
                  <TouchableOpacity style={styles.btnGhost} onPress={togglePinned}><Text style={styles.btnGhostText}>{detailFriend.pinned ? '取消置顶' : '置顶'}</Text></TouchableOpacity>
                  <TouchableOpacity style={styles.btnGhost} onPress={toggleBlocked}><Text style={styles.btnGhostText}>{detailFriend.blocked ? '解除拉黑' : '拉黑'}</Text></TouchableOpacity>
                  <TouchableOpacity style={styles.btnDanger} onPress={deleteFriend}><Text style={styles.btnText}>删除</Text></TouchableOpacity>
                </View>
                <TouchableOpacity style={styles.modalClose} onPress={() => setDetailFriend(null)}><Text style={styles.modalCloseText}>关闭</Text></TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* 更新弹窗 */}
      <Modal visible={!!updateInfo} transparent animationType="fade" onRequestClose={() => setUpdateInfo(null)}>
        <View style={styles.modalMask}>
          <View style={styles.modal}>
            <Text style={styles.modalTitle}>发现新版本 {updateInfo ? updateInfo.versionName : ''}</Text>
            <Text style={styles.conn}>更新内容：{updateInfo ? updateInfo.note : ''}</Text>
            <View style={styles.row}>
              <TouchableOpacity style={styles.btn} onPress={() => { if (updateInfo) Linking.openURL(updateInfo.apkUrl); }}>
                <Text style={styles.btnText}>去更新</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.btnGhost} onPress={() => setUpdateInfo(null)}>
                <Text style={styles.btnGhostText}>跳过</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      <StatusBar style="light" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f2f4f7' },
  header: { backgroundColor: '#2f6fe0', padding: 16, paddingTop: 56 },
  title: { color: '#fff', fontSize: 18, fontWeight: 'bold' },
  sub: { color: '#d6e4ff', fontSize: 12, marginTop: 2 },
  backDark: { color: '#2f6fe0', fontSize: 14, marginBottom: 8 },
  back: { color: '#fff', fontSize: 16, marginBottom: 4 },
  imgBtn: { paddingHorizontal: 8, justifyContent: 'center' },
  imgBtnText: { fontSize: 24 },
  imgMsg: { width: 160, height: 160, borderRadius: 8 },
  chatTitle: { color: '#1f2937', fontSize: 18, fontWeight: 'bold', marginBottom: 12 },
  list: { flex: 1, padding: 12 },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 14, marginBottom: 12 },
  cardTitle: { color: '#1f2937', fontSize: 15, fontWeight: '600', marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', marginTop: 8 },
  btn: { backgroundColor: '#2f6fe0', borderRadius: 8, paddingHorizontal: 16, paddingVertical: 9, marginRight: 8 },
  btnText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  btnGhost: { backgroundColor: '#eef2f8', borderRadius: 8, paddingHorizontal: 14, paddingVertical: 9, marginRight: 8, marginTop: 8 },
  btnGhostText: { color: '#2f6fe0', fontSize: 14, fontWeight: '600' },
  btnDanger: { backgroundColor: '#e05252', borderRadius: 8, paddingHorizontal: 14, paddingVertical: 9, marginTop: 8 },
  ip: { color: '#2f6fe0', fontSize: 13, marginTop: 8 },
  ipInput: { flex: 1, backgroundColor: '#f0f2f6', color: '#1f2937', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14 },
  conn: { color: '#8a94a6', fontSize: 12, marginTop: 8 },
  peerBox: { backgroundColor: '#f0f5ff', borderRadius: 8, padding: 10, marginTop: 10 },
  peerText: { color: '#1f2937', fontSize: 14, marginBottom: 8 },
  friendRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: '#f0f2f6' },
  friendName: { color: '#1f2937', fontSize: 16 },
  friendCode: { color: '#98a2b3', fontSize: 12 },
  more: { color: '#98a2b3', fontSize: 22, paddingHorizontal: 10 },
  badge: { backgroundColor: '#e05252', color: '#fff', borderRadius: 9, fontSize: 12, paddingHorizontal: 7, paddingVertical: 2, overflow: 'hidden' },
  empty: { color: '#98a2b3', fontSize: 13, marginTop: 12, lineHeight: 19 },
  msgMine: { alignItems: 'flex-end', marginBottom: 10 },
  msgOther: { alignItems: 'flex-start', marginBottom: 10 },
  bubbleMine: { backgroundColor: '#2f6fe0', borderRadius: 12, padding: 10, maxWidth: '80%' },
  bubbleOther: { backgroundColor: '#ffffff', borderRadius: 12, padding: 10, maxWidth: '80%' },
  textMine: { color: '#fff', fontSize: 15 },
  textOther: { color: '#1f2937', fontSize: 15 },
  inputRow: { flexDirection: 'row', padding: 10, backgroundColor: '#fff' },
  input: { flex: 1, backgroundColor: '#f0f2f6', color: '#1f2937', borderRadius: 8, paddingHorizontal: 14, paddingVertical: 10, fontSize: 16, marginRight: 8 },
  tabbar: { flexDirection: 'row', backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: '#e5e9f0', paddingVertical: 6 },
  tabItem: { flex: 1, alignItems: 'center', paddingVertical: 4 },
  tabLabel: { color: '#8a94a6', fontSize: 12 },
  tabActive: { color: '#2f6fe0', fontWeight: '600' },
  momentAuthor: { color: '#2f6fe0', fontSize: 14, fontWeight: '600', marginBottom: 4 },
  momentText: { color: '#1f2937', fontSize: 15, lineHeight: 21 },
  like: { color: '#2f6fe0', fontSize: 13, marginRight: 8 },
  likeNames: { color: '#2f6fe0', fontSize: 12, flex: 1 },
  comment: { color: '#1f2937', fontSize: 13, marginTop: 4, lineHeight: 19 },
  commentName: { color: '#2f6fe0', fontWeight: '600' },
  meHeader: { alignItems: 'center', paddingVertical: 20 },
  avatar: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#2f6fe0', alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontSize: 28, fontWeight: 'bold' },
  meName: { color: '#1f2937', fontSize: 18, fontWeight: '600', marginTop: 8 },
  meCode: { color: '#98a2b3', fontSize: 13, marginTop: 4 },
  modalMask: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  modal: { backgroundColor: '#fff', borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 20, paddingBottom: 32 },
  modalTitle: { color: '#1f2937', fontSize: 18, fontWeight: 'bold', marginBottom: 4 },
  modalLabel: { color: '#8a94a6', fontSize: 13, marginTop: 14, marginBottom: 6 },
  modalClose: { marginTop: 18, alignItems: 'center', paddingVertical: 10 },
  modalCloseText: { color: '#8a94a6', fontSize: 15 },
});
