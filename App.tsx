import React, { useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ConnectScreen from './src/screens/agentWatch/ConnectScreen';
import AgentWatchScreen from './src/screens/agentWatch/AgentWatchScreen';

const STORAGE_KEY = 'agentwatch_bridge_url';

const App: React.FC = () => {
  const [bridgeUrl, setBridgeUrl] = useState<string | null>(null);

  // Restore last connection on mount
  React.useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then(saved => {
      if (saved) setBridgeUrl(saved);
    });
  }, []);

  if (!bridgeUrl) {
    return <ConnectScreen onConnect={setBridgeUrl} />;
  }

  return (
    <AgentWatchScreen
      bridgeUrl={bridgeUrl}
      onDisconnect={() => setBridgeUrl(null)}
    />
  );
};

export default App;
