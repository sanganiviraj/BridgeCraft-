import { useState, useEffect, useRef, useCallback } from 'react';
import { AgentStatus, FileNode, ChatMessage } from '../types/agentWatch';

type FileContentCallback = (path: string, content: string, language?: string) => void;

type FileChange = {
  path: string;
  content?: string;
  timestamp: number;
  isAgent?: boolean;
};

const RECONNECT_DELAY_MS = 3000;

export const useAgentWatch = (bridgeUrl: string) => {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const agentStatusRef = useRef<AgentStatus>('disconnected');

  // Callbacks registered by the screen
  const onFileContent = useRef<FileContentCallback | null>(null);
  const onAgentFileUpdate = useRef<FileContentCallback | null>(null);

  const [connected, setConnected] = useState(false);
  const [agentStatus, setAgentStatus] = useState<AgentStatus>('disconnected');
  const [workspacePath, setWorkspacePath] = useState('');
  const [fileTree, setFileTree] = useState<FileNode[]>([]);
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([]);
  const [fileChanges, setFileChanges] = useState<FileChange[]>([]);

  // Keep ref in sync for use inside WS message handler closures
  useEffect(() => {
    agentStatusRef.current = agentStatus;
  }, [agentStatus]);

  const sendWS = useCallback((data: object) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(data));
    }
  }, []);

  const handleMessage = useCallback((data: any) => {
    switch (data.type) {
      case 'init':
        setAgentStatus(data.agentStatus ?? 'idle');
        if (data.workspacePath) setWorkspacePath(data.workspacePath);
        if (data.fileTree) setFileTree(data.fileTree);
        if (data.promptHistory) setChatHistory(data.promptHistory);
        if (data.fileChanges) setFileChanges(data.fileChanges);
        break;

      case 'file_tree':
        setFileTree(data.tree ?? []);
        if (data.workspacePath) setWorkspacePath(data.workspacePath);
        break;

      case 'agent_status': {
        const status: AgentStatus = data.status ?? 'idle';
        setAgentStatus(status);

        if (status === 'complete' || status === 'done') {
          setChatHistory(prev => [
            ...prev,
            { type: 'chat_message', role: 'system', content: `✅ Done: ${data.result ?? 'Task completed'}`, timestamp: Date.now() },
          ]);
        } else if (status === 'error') {
          setChatHistory(prev => [
            ...prev,
            { type: 'chat_message', role: 'system', content: `❌ Error: ${data.error ?? 'Unknown error'}`, timestamp: Date.now() },
          ]);
        }
        break;
      }

      case 'chat_message':
        setChatHistory(prev => [
          ...prev,
          { type: 'chat_message', role: data.role, content: data.content, timestamp: data.timestamp ?? Date.now() },
        ]);
        break;

      case 'file_update':
      case 'file_changed': {
        if (!data.path || data.path.includes('.agent_prompts.log')) break;

        const isAgentPush =
          data.type === 'file_update' || agentStatusRef.current === 'running';

        if (isAgentPush) {
          setFileChanges(prev => [
            ...prev,
            { path: data.path, content: data.content, timestamp: data.timestamp ?? Date.now(), isAgent: true },
          ]);
        }

        // Agent-pushed files auto-open in editor; manual saves only update if already open
        if (data.type === 'file_update' && onAgentFileUpdate.current) {
          onAgentFileUpdate.current(data.path, data.content, data.language);
        } else if (onFileContent.current) {
          onFileContent.current(data.path, data.content, data.language);
        }
        break;
      }

      case 'file_content':
        if (onFileContent.current) {
          onFileContent.current(data.path, data.content, data.language);
        }
        break;

      case 'file_deleted':
        setFileChanges(prev => [
          ...prev,
          { path: `[deleted] ${data.path}`, timestamp: data.timestamp ?? Date.now() },
        ]);
        break;

      case 'prompt_queued':
        setChatHistory(prev => {
          const isDuplicate = prev.some(
            m => m.content === data.prompt && m.role === 'user' && Date.now() - m.timestamp < 2000,
          );
          if (isDuplicate) return prev;
          return [...prev, { type: 'chat_message', role: 'user', content: data.prompt, timestamp: Date.now() }];
        });
        break;

      case 'cancel_requested':
        setChatHistory(prev => [
          ...prev,
          { type: 'system', content: 'Task cancellation requested.', timestamp: Date.now() },
        ]);
        break;
    }
  }, []);

  const connectWS = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) return;

    const ws = new WebSocket(bridgeUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      setConnected(true);
      setAgentStatus('idle');
    };

    ws.onmessage = event => {
      try {
        handleMessage(JSON.parse(event.data));
      } catch {
        // Silently discard malformed messages
      }
    };

    ws.onclose = () => {
      setConnected(false);
      setAgentStatus('disconnected');
      reconnectTimer.current = setTimeout(connectWS, RECONNECT_DELAY_MS);
    };

    ws.onerror = () => ws.close();
  }, [bridgeUrl, handleMessage]);

  useEffect(() => {
    connectWS();
    return () => {
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
      wsRef.current?.close();
    };
  }, [connectWS]);

  return {
    connected,
    agentStatus,
    workspacePath,
    fileTree,
    chatHistory,
    fileChanges,
    sendWS,
    registerOnFileContent: (cb: FileContentCallback) => { onFileContent.current = cb; },
    registerOnAgentFileUpdate: (cb: FileContentCallback) => { onAgentFileUpdate.current = cb; },
  };
};
