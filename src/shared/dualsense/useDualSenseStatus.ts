import { useCallback, useEffect, useState } from 'react';
import { dualsenseService, type DualSenseConnectionStatus } from './hidService';

export function useDualSenseStatus() {
  const [status, setStatus] = useState<DualSenseConnectionStatus>(() =>
    dualsenseService.getStatus()
  );
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [connecting, setConnecting] = useState<boolean>(false);

  useEffect(() => {
    return dualsenseService.subscribeStatus(setStatus);
  }, []);

  const connect = useCallback(async () => {
    setConnecting(true);
    const res = await dualsenseService.connect();
    setConnecting(false);
    setStatusMessage(res.message);
    return res;
  }, []);

  return {
    ...status,
    statusMessage,
    connecting,
    connect,
  };
}
