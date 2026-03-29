import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Platform,
  StatusBar,
  ActivityIndicator,
  Keyboard,
  ScrollView,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = 'agentwatch_bridge_url';
const RECENT_KEY = 'agentwatch_recent_urls';
const CONNECTION_TIMEOUT_MS = 8000;
const MAX_RECENT_URLS = 5;

interface Props {
  onConnect: (wsUrl: string) => void;
}

/**
 * Normalizes an HTTP/raw URL to a WebSocket URL.
 */
const toWsUrl = (input: string): string => {
  if (input.startsWith('https://')) return input.replace('https://', 'wss://');
  if (input.startsWith('http://')) return input.replace('http://', 'ws://');
  if (input.startsWith('ws://') || input.startsWith('wss://')) return input;
  const isRemote = input.includes('ngrok') || input.includes('.app');
  return isRemote ? `wss://${input}` : `ws://${input}`;
};

const ConnectScreen: React.FC<Props> = ({ onConnect }) => {
  const [url, setUrl] = useState('');
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState('');
  const [recentUrls, setRecentUrls] = useState<string[]>([]);

  React.useEffect(() => {
    const restoreState = async () => {
      const [saved, recent] = await Promise.all([
        AsyncStorage.getItem(STORAGE_KEY),
        AsyncStorage.getItem(RECENT_KEY),
      ]);
      if (saved) setUrl(saved);
      if (recent) {
        try { setRecentUrls(JSON.parse(recent)); } catch { /* ignore */ }
      }
    };
    restoreState();
  }, []);

  const persistUrl = useCallback(async (wsUrl: string) => {
    await AsyncStorage.setItem(STORAGE_KEY, wsUrl);
    const updated = [wsUrl, ...recentUrls.filter(u => u !== wsUrl)].slice(0, MAX_RECENT_URLS);
    setRecentUrls(updated);
    await AsyncStorage.setItem(RECENT_KEY, JSON.stringify(updated));
  }, [recentUrls]);

  const handleConnect = useCallback(async () => {
    Keyboard.dismiss();
    const input = url.trim();
    if (!input) {
      setError('Please enter a bridge server URL.');
      return;
    }

    setTesting(true);
    setError('');
    const wsUrl = toWsUrl(input);

    try {
      const ws = new WebSocket(wsUrl);

      const timeout = setTimeout(() => {
        ws.close();
        setTesting(false);
        setError('Connection timed out. Is the bridge server running?');
      }, CONNECTION_TIMEOUT_MS);

      ws.onopen = () => {
        clearTimeout(timeout);
        ws.close();
        setTesting(false);
        persistUrl(wsUrl);
        onConnect(wsUrl);
      };

      ws.onerror = () => {
        clearTimeout(timeout);
        setTesting(false);
        setError('Could not connect. Check the URL and server status.');
      };
    } catch (e: any) {
      setTesting(false);
      setError(e?.message ?? 'Invalid URL format.');
    }
  }, [url, onConnect, persistUrl]);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1e1e1e" />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">

        <View style={styles.logoArea}>
          <View style={styles.logoBox}>
            <Text style={styles.logoText}>BC</Text>
          </View>
          <Text style={styles.title}>BridgeCraft</Text>
          <Text style={styles.subtitle}>Connect to your IDE bridge server</Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.label}>Bridge Server URL</Text>
          <TextInput
            style={styles.input}
            value={url}
            onChangeText={t => { setUrl(t); setError(''); }}
            placeholder="e.g. 192.168.1.42:3001"
            placeholderTextColor="#585858"
            autoCapitalize="none"
            keyboardType="url"
            onSubmitEditing={handleConnect}
          />
          {!!error && <Text style={styles.error}>{error}</Text>}
          <TouchableOpacity
            style={[styles.connectBtn, testing && styles.connectBtnDisabled]}
            onPress={handleConnect}
            disabled={testing}
          >
            {testing
              ? <ActivityIndicator color="#fff" />
              : <Text style={styles.connectBtnText}>Connect</Text>
            }
          </TouchableOpacity>
        </View>

        {recentUrls.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.label}>Recent</Text>
            {recentUrls.map(u => (
              <TouchableOpacity
                key={u}
                style={styles.recentItem}
                onPress={() => { setUrl(u); setError(''); }}
              >
                <Text style={styles.recentUrl} numberOfLines={1}>{u}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        <View style={styles.hints}>
          <Text style={styles.hintsTitle}>Quick Connect Tips</Text>
          <Text style={styles.hintText}>• Same Wi-Fi? Use your local IP (e.g. 192.168.x.x:3001)</Text>
          <Text style={styles.hintText}>• Different network? Use ngrok for a public URL.</Text>
        </View>

      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#1e1e1e' },
  content: { padding: 24, paddingTop: 60 },
  logoArea: { alignItems: 'center', marginBottom: 40 },
  logoBox: {
    width: 72, height: 72, borderRadius: 18,
    backgroundColor: '#007acc',
    alignItems: 'center', justifyContent: 'center', marginBottom: 16,
  },
  logoText: { color: '#fff', fontSize: 28, fontWeight: '800' },
  title: { color: '#d4d4d4', fontSize: 24, fontWeight: '700' },
  subtitle: { color: '#858585', fontSize: 14, marginTop: 4 },
  section: { marginBottom: 30 },
  label: {
    color: '#858585', fontSize: 11,
    fontWeight: '700', textTransform: 'uppercase', marginBottom: 8,
  },
  input: {
    backgroundColor: '#2d2d2d', borderRadius: 10,
    padding: 14, color: '#d4d4d4', fontSize: 15,
    borderWidth: 1, borderColor: '#404040',
  },
  error: {
    color: '#ff5f57', fontSize: 12, marginTop: 10,
    backgroundColor: '#3a1d1d', padding: 10, borderRadius: 8,
  },
  connectBtn: {
    backgroundColor: '#007acc', borderRadius: 10,
    paddingVertical: 14, alignItems: 'center', marginTop: 20,
  },
  connectBtnDisabled: { backgroundColor: '#3c3c3c' },
  connectBtnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  recentItem: { backgroundColor: '#252526', borderRadius: 8, padding: 12, marginBottom: 8 },
  recentUrl: {
    color: '#007acc', fontSize: 13,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  hints: { backgroundColor: '#252526', borderRadius: 12, padding: 16 },
  hintsTitle: { color: '#d4d4d4', fontSize: 14, fontWeight: '600', marginBottom: 10 },
  hintText: { color: '#aaa', fontSize: 13, marginBottom: 5, lineHeight: 20 },
});

export default ConnectScreen;
