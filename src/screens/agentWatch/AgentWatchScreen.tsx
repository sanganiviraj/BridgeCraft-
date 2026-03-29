import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Platform,
  Animated,
  FlatList,
  KeyboardAvoidingView,
} from 'react-native';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import { WebView } from 'react-native-webview';
import { useAgentWatch } from '../../hooks/useAgentWatch';
import { CodeViewerProps, ActivePanel, FileNode } from '../../types/agentWatch';
import {
  SIDEBAR_WIDTH,
  getFileIconColor,
  getFileIcon,
  formatTime,
  countFiles,
} from '../../utils/agentWatch';
import { wp, hp, fontSize } from '../../utils/responsive';
import FileTreeItem from '../../components/agentWatch/FileTreeItem';

// ─── Constants ───────────────────────────────────────────────────────────────

const HAPTIC_OPTIONS = {
  enableVibrateFallback: true,
  ignoreAndroidSystemSettings: false,
};

const MONACO_SOURCE = Platform.select({
  ios: require('../../assets/web/monaco.html'),
  android: { uri: 'file:///android_asset/monaco.html' },
});

// ─── Status Helpers ──────────────────────────────────────────────────────────

const ACTIVE_STATUSES = new Set(['idle', 'complete', 'done']);

const getStatusColor = (status: string) => {
  if (status === 'running') return '#f7df1e';
  if (status === 'error') return '#ff5f57';
  if (ACTIVE_STATUSES.has(status)) return '#28c840';
  return '#858585';
};

const getStatusLabel = (status: string) => {
  if (status === 'running') return 'Agent Running';
  if (status === 'error') return 'Error';
  if (ACTIVE_STATUSES.has(status)) return 'Ready';
  return 'Disconnected';
};

// ─── Component ───────────────────────────────────────────────────────────────

const AgentWatchScreen: React.FC<CodeViewerProps> = ({ bridgeUrl, onDisconnect }) => {
  const {
    connected,
    agentStatus,
    fileTree,
    chatHistory,
    fileChanges,
    sendWS,
    registerOnFileContent,
    registerOnAgentFileUpdate,
  } = useAgentWatch(bridgeUrl);

  const webViewRef = useRef<WebView>(null);
  const activeFileRef = useRef('');
  const pendingMessages = useRef<string[]>([]);
  const chatScrollRef = useRef<FlatList>(null);

  const [editorReady, setEditorReady] = useState(false);
  const [activeFilePath, setActiveFilePath] = useState('');
  const [activeFileContent, setActiveFileContent] = useState('');
  const [activeFileLanguage, setActiveFileLanguage] = useState('');
  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [activePanel, setActivePanel] = useState<ActivePanel>('editor');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [promptText, setPromptText] = useState('');

  const sidebarAnim = useRef(new Animated.Value(-SIDEBAR_WIDTH)).current;

  // ─── Effects ───────────────────────────────────────────────────────────────

  // Keep activeFileRef in sync for use inside stable callbacks
  useEffect(() => { activeFileRef.current = activeFilePath; }, [activeFilePath]);

  // Auto-scroll chat to bottom on new messages
  useEffect(() => {
    if (chatHistory.length > 0 && activePanel === 'chat') {
      setTimeout(() => chatScrollRef.current?.scrollToEnd({ animated: true }), 200);
    }
  }, [chatHistory, activePanel]);

  // Haptic feedback on agent status changes
  useEffect(() => {
    if (agentStatus === 'complete' || agentStatus === 'done') {
      ReactNativeHapticFeedback.trigger('notificationSuccess', HAPTIC_OPTIONS);
    } else if (agentStatus === 'error') {
      ReactNativeHapticFeedback.trigger('notificationError', HAPTIC_OPTIONS);
    } else if (agentStatus === 'running') {
      ReactNativeHapticFeedback.trigger('impactLight', HAPTIC_OPTIONS);
    }
  }, [agentStatus]);

  // Update editor when the currently open file's content changes
  useEffect(() => {
    registerOnFileContent((path, content, language) => {
      if (path !== activeFileRef.current) return;
      if (language) {
        setActiveFileLanguage(language);
        sendToEditor({ type: 'set_language', language });
      }
      setActiveFileContent(content);
      sendToEditor({ type: 'set_code', code: content });
    });
  }, [registerOnFileContent]);

  // Auto-open files pushed by the agent
  useEffect(() => {
    registerOnAgentFileUpdate((path, content, language) => {
      const lang = language ?? 'plaintext';
      setActiveFilePath(path);
      setActiveFileLanguage(lang);
      setActiveFileContent(content);
      setOpenTabs(prev => prev.includes(path) ? prev : [...prev, path]);
      setActivePanel('editor');
      sendToEditor({ type: 'set_language', language: lang });
      sendToEditor({ type: 'set_code', code: content });
    });
  }, [registerOnAgentFileUpdate]);

  // ─── Helpers ───────────────────────────────────────────────────────────────

  const sendToEditor = useCallback((msg: object) => {
    const json = JSON.stringify(msg);
    if (webViewRef.current && editorReady) {
      webViewRef.current.postMessage(json);
    } else {
      pendingMessages.current.push(json);
    }
  }, [editorReady]);

  const openFile = useCallback((filePath: string) => {
    setActiveFilePath(filePath);
    setOpenTabs(prev => prev.includes(filePath) ? prev : [...prev, filePath]);
    setActivePanel('editor');
    sendWS({ type: 'request_file', path: filePath });
    closeSidebar();
  }, [sendWS]);

  const closeTab = useCallback((filePath: string) => {
    setOpenTabs(prev => {
      const next = prev.filter(p => p !== filePath);
      if (activeFileRef.current === filePath) {
        if (next.length > 0) {
          const idx = prev.indexOf(filePath);
          openFile(next[Math.max(0, idx - 1)]);
        } else {
          setActiveFilePath('');
          setActiveFileContent('');
          setActiveFileLanguage('');
          sendToEditor({ type: 'set_code', code: '' });
        }
      }
      return next;
    });
  }, [openFile, sendToEditor]);

  const toggleSidebar = useCallback(() => {
    const toValue = sidebarOpen ? -SIDEBAR_WIDTH : 0;
    Animated.timing(sidebarAnim, { toValue, duration: 250, useNativeDriver: true }).start();
    setSidebarOpen(prev => !prev);
  }, [sidebarOpen, sidebarAnim]);

  const closeSidebar = useCallback(() => {
    if (!sidebarOpen) return;
    Animated.timing(sidebarAnim, { toValue: -SIDEBAR_WIDTH, duration: 250, useNativeDriver: true }).start();
    setSidebarOpen(false);
  }, [sidebarOpen, sidebarAnim]);

  const toggleFolder = useCallback((path: string) => {
    setExpandedFolders(prev => {
      const next = new Set(prev);
      next.has(path) ? next.delete(path) : next.add(path);
      return next;
    });
  }, []);

  const sendPrompt = useCallback(() => {
    const text = promptText.trim();
    if (!text) return;
    sendWS({ type: 'send_prompt', prompt: text });
    setPromptText('');
  }, [promptText, sendWS]);

  const handleEditorMessage = useCallback((e: any) => {
    const data = JSON.parse(e.nativeEvent.data);
    if (data.type !== 'editor_ready') return;
    setEditorReady(true);
    if (activeFileRef.current && activeFileContent) {
      webViewRef.current?.postMessage(JSON.stringify({ type: 'set_language', language: activeFileLanguage || 'plaintext' }));
      webViewRef.current?.postMessage(JSON.stringify({ type: 'set_code', code: activeFileContent }));
    }
    pendingMessages.current.forEach(msg => webViewRef.current?.postMessage(msg));
    pendingMessages.current = [];
  }, [activeFileContent, activeFileLanguage]);

  // ─── Render ────────────────────────────────────────────────────────────────

  const statusColor = getStatusColor(agentStatus);
  const statusLabel = getStatusLabel(agentStatus);

  const renderChatItem = useCallback(({ item }: { item: any }) => {
    const isSystem = item.role === 'system';
    return (
      <View style={[
        styles.chatBubble,
        item.role === 'user' ? styles.chatBubbleUser :
          isSystem ? styles.chatBubbleSystem : styles.chatBubbleAssistant,
      ]}>
        {isSystem && <Text style={styles.systemIcon}>🤖</Text>}
        <Text style={[styles.chatContent, isSystem && styles.chatContentSystem]}>
          {item.content}
        </Text>
        <Text style={styles.chatTime}>{formatTime(item.timestamp)}</Text>
      </View>
    );
  }, []);

  const renderChangeItem = useCallback(({ item }: { item: any }) => (
    <TouchableOpacity style={styles.changeCard} onPress={() => openFile(item.path)}>
      <View style={styles.changeHeader}>
        <Text style={styles.changeIcon}>📝</Text>
        <Text style={styles.changePath} numberOfLines={1}>{item.path}</Text>
      </View>
      {!!item.content && (
        <View style={styles.codePreview}>
          <Text style={styles.codePreviewText} numberOfLines={6}>{item.content.trim()}</Text>
        </View>
      )}
      <View style={styles.changeDetails}>
        <Text style={styles.changeType}>⚡ Modified</Text>
        <Text style={styles.changeTime}>{formatTime(item.timestamp)}</Text>
      </View>
      <Text style={styles.tapToView}>Tap to view →</Text>
    </TouchableOpacity>
  ), [openFile]);

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <StatusBar barStyle="light-content" backgroundColor="#1e1e1e" />

      {/* ── Title Bar ── */}
      <View style={styles.titleBar}>
        <View style={styles.titleLeft}>
          <TouchableOpacity onPress={toggleSidebar} style={styles.menuBtn}>
            <Text style={styles.menuIcon}>{sidebarOpen ? '✕' : '☰'}</Text>
          </TouchableOpacity>
          <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
          <Text style={styles.titleText}>{statusLabel}</Text>
        </View>
        <View style={styles.titleRight}>
          {connected && <View style={styles.connBadge}><Text style={styles.connBadgeText}>LIVE</Text></View>}
          {fileTree.length > 0 && <View style={styles.fileBadge}><Text style={styles.fileBadgeText}>{countFiles(fileTree)} files</Text></View>}
        </View>
      </View>

      {/* ── Panel Tabs ── */}
      <View style={styles.panelBar}>
        {(['editor', 'chat', 'changes'] as ActivePanel[]).map(panel => (
          <TouchableOpacity
            key={panel}
            style={[styles.panelTab, activePanel === panel && styles.panelTabActive]}
            onPress={() => setActivePanel(panel)}
          >
            <Text style={[styles.panelTabText, activePanel === panel && styles.panelTabTextActive]}>
              {panel === 'editor' ? '< > Editor' : panel === 'chat' ? '💬 Chat' : '📝 Changes'}
            </Text>
            {panel === 'chat' && agentStatus === 'running' && <View style={styles.runningDot} />}
          </TouchableOpacity>
        ))}
      </View>

      {/* ── Editor Panel ── */}
      <View style={{ flex: 1, display: activePanel === 'editor' ? 'flex' : 'none' }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabBar}>
          {openTabs.map(p => {
            const name = p.split('/').pop() ?? '';
            const isActive = p === activeFilePath;
            return (
              <View key={p} style={[styles.tab, isActive && styles.activeTab]}>
                <TouchableOpacity style={styles.tabClickArea} onPress={() => openFile(p)}>
                  <Text style={[styles.tabIcon, { color: getFileIconColor(name) }]}>{getFileIcon(name)}</Text>
                  <Text style={[styles.tabText, isActive && styles.activeTabText]} numberOfLines={1}>{name}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.closeBtn} onPress={() => closeTab(p)}>
                  <Text style={styles.closeBtnText}>×</Text>
                </TouchableOpacity>
                {isActive && <View style={styles.activeIndicator} />}
              </View>
            );
          })}
        </ScrollView>
        <View style={styles.breadcrumb}>
          <Text style={styles.breadcrumbText}>{activeFilePath || 'Select a file'}</Text>
        </View>
        <WebView
          ref={webViewRef}
          source={MONACO_SOURCE}
          onMessage={handleEditorMessage}
          javaScriptEnabled
          domStorageEnabled
        />
      </View>

      {/* ── Changes Panel ── */}
      <View style={{ flex: 1, display: activePanel === 'changes' ? 'flex' : 'none' }}>
        <FlatList
          data={[...fileChanges].reverse()}
          keyExtractor={(_, i) => i.toString()}
          renderItem={renderChangeItem}
          ListEmptyComponent={() => (
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>No changes detected yet</Text>
            </View>
          )}
          contentContainerStyle={{ padding: 15 }}
        />
      </View>

      {/* ── Chat Panel ── */}
      <View style={{ flex: 1, display: activePanel === 'chat' ? 'flex' : 'none' }}>
        <FlatList
          ref={chatScrollRef}
          data={chatHistory}
          keyExtractor={(_, i) => i.toString()}
          renderItem={renderChatItem}
          ListFooterComponent={() => (
            <View style={styles.chatFooter}>
              {agentStatus === 'running' ? (
                <View style={styles.typingContainer}>
                  <View style={styles.typingDot} />
                  <View style={styles.typingDot} />
                  <View style={styles.typingDot} />
                  <Text style={styles.typingText}>Agent is thinking…</Text>
                </View>
              ) : (
                <Text style={styles.footerStatus}>Last sync: {formatTime(Date.now())}</Text>
              )}
            </View>
          )}
          contentContainerStyle={{ padding: 10, paddingBottom: 50 }}
        />
        <View style={styles.promptBar}>
          <TextInput
            style={styles.promptInput}
            value={promptText}
            onChangeText={setPromptText}
            placeholder="Send an instruction…"
            placeholderTextColor="#888"
            onSubmitEditing={sendPrompt}
          />
          <TouchableOpacity style={styles.sendBtn} onPress={sendPrompt}>
            <Text style={styles.sendBtnText}>→</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* ── Sidebar ── */}
      {sidebarOpen && (
        <TouchableOpacity style={styles.overlay} activeOpacity={1} onPress={closeSidebar} />
      )}
      <Animated.View style={[styles.sidebar, { transform: [{ translateX: sidebarAnim }] }]}>
        <ScrollView style={{ flex: 1 }}>
          {fileTree.map((node: FileNode) => (
            <FileTreeItem
              key={node.path}
              node={node}
              depth={0}
              expanded={expandedFolders}
              onToggle={toggleFolder}
              onOpen={openFile}
              activePath={activeFilePath}
            />
          ))}
        </ScrollView>
      </Animated.View>
    </KeyboardAvoidingView>
  );
};

// ─── Styles ──────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#1e1e1e' },

  // Title Bar
  titleBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#323233', paddingHorizontal: 12, paddingVertical: 10 },
  titleLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  titleRight: { flexDirection: 'row', gap: 10 },
  menuBtn: { padding: 4 },
  menuIcon: { color: '#ccc', fontSize: 20 },
  statusDot: { width: 10, height: 10, borderRadius: 5 },
  titleText: { color: '#ccc', fontSize: 14, fontWeight: '600' },
  connBadge: { backgroundColor: '#28c840', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  connBadgeText: { color: '#fff', fontSize: 10, fontWeight: '700' },
  fileBadge: { backgroundColor: '#3c3c3c', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  fileBadgeText: { color: '#aaa', fontSize: 10 },

  // Panel Tabs
  panelBar: { flexDirection: 'row', backgroundColor: '#252526', borderBottomWidth: 1, borderBottomColor: '#1e1e1e' },
  panelTab: { flex: 1, alignItems: 'center', paddingVertical: 10, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  panelTabActive: { borderBottomColor: '#007acc' },
  panelTabText: { color: '#888', fontSize: 12 },
  panelTabTextActive: { color: '#fff' },
  runningDot: { position: 'absolute', top: 8, right: 10, width: 6, height: 6, borderRadius: 3, backgroundColor: '#f7df1e' },

  // Editor Tabs
  tabBar: { backgroundColor: '#252526', maxHeight: 40 },
  tab: { flexDirection: 'row', alignItems: 'center', minWidth: 100, borderRightWidth: 1, borderRightColor: '#1e1e1e' },
  tabClickArea: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 15, paddingVertical: 10, gap: 8, flexGrow: 1 },
  activeTab: { backgroundColor: '#1e1e1e' },
  tabIcon: { fontSize: 10, fontWeight: '700' },
  tabText: { color: '#888', fontSize: 12 },
  activeTabText: { color: '#fff' },
  activeIndicator: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 2, backgroundColor: '#007acc' },
  closeBtn: { paddingHorizontal: 10, paddingVertical: 10 },
  closeBtnText: { color: '#888', fontSize: 14 },
  breadcrumb: { backgroundColor: '#1e1e1e', paddingHorizontal: 15, paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: '#2d2d2d' },
  breadcrumbText: { color: '#888', fontSize: 11 },

  // Chat
  chatBubble: { padding: 12, borderRadius: 10, marginVertical: 4, maxWidth: '80%' },
  chatBubbleUser: { backgroundColor: '#264f78', alignSelf: 'flex-end' },
  chatBubbleAssistant: { backgroundColor: '#2d2d2d', alignSelf: 'flex-start' },
  chatBubbleSystem: { backgroundColor: 'rgba(40, 200, 64, 0.05)', borderColor: 'rgba(40, 200, 64, 0.4)', borderWidth: 1, alignSelf: 'center', width: '92%', padding: 10, marginVertical: 8, borderStyle: 'dashed', borderRadius: 8 },
  systemIcon: { fontSize: fontSize(14), marginBottom: 2 },
  chatContent: { color: '#eee', fontSize: fontSize(13), lineHeight: 18 },
  chatContentSystem: { color: '#28c840', fontWeight: '700', fontSize: fontSize(11) },
  chatTime: { color: '#666', fontSize: fontSize(9), marginTop: 2, alignSelf: 'flex-end' },
  chatFooter: { padding: 10, alignItems: 'center', marginBottom: 20 },
  footerStatus: { color: '#444', fontSize: fontSize(9), textTransform: 'uppercase', letterSpacing: 1.5 },
  typingContainer: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  typingDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: '#f7df1e' },
  typingText: { color: '#f7df1e', fontSize: 11, fontStyle: 'italic', marginLeft: 5 },
  promptBar: { flexDirection: 'row', padding: 10, gap: 10, backgroundColor: '#252526' },
  promptInput: { flex: 1, backgroundColor: '#3c3c3c', borderRadius: 8, paddingHorizontal: 15, color: '#fff' },
  sendBtn: { backgroundColor: '#007acc', width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  sendBtnText: { color: '#fff', fontSize: 20 },

  // Changes
  changeCard: { backgroundColor: '#252526', borderRadius: 12, padding: 15, marginBottom: 12, borderWidth: 1, borderColor: '#333' },
  changeHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  changeIcon: { fontSize: 16 },
  changePath: { color: '#ccc', fontSize: fontSize(12), fontWeight: '600', flex: 1 },
  changeDetails: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  changeType: { color: '#f7df1e', fontSize: fontSize(10), fontWeight: '700', textTransform: 'uppercase' },
  changeTime: { color: '#666', fontSize: fontSize(10) },
  codePreview: { backgroundColor: '#1a1a1b', padding: 10, borderRadius: 8, marginVertical: 10, borderWidth: 1, borderColor: '#2d2d2d', maxHeight: 120 },
  codePreviewText: { color: '#8ac926', fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', fontSize: fontSize(9), lineHeight: 14 },
  tapToView: { color: '#007acc', fontSize: fontSize(10), marginTop: 10, fontStyle: 'italic', fontWeight: '600' },

  // Shared
  emptyContainer: { flex: 1, height: 300, alignItems: 'center', justifyContent: 'center' },
  emptyText: { color: '#666', fontSize: fontSize(13) },

  // Sidebar
  sidebar: { position: 'absolute', top: 0, left: 0, bottom: 0, width: SIDEBAR_WIDTH, backgroundColor: '#252526', zIndex: 100, paddingVertical: 20 },
  overlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 90 },
});

export default AgentWatchScreen;
