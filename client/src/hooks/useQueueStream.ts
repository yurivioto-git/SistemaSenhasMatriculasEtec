import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { CallEvent, PublicState } from '../types';

export interface UseQueueStreamOptions {
  onCallEvent?: (event: CallEvent) => void;
  /** Telas da equipe: busca o estado completo (com login) a cada mudança. */
  fetchState?: () => Promise<PublicState>;
}

export function useQueueStream(options: UseQueueStreamOptions = {}) {
  const [state, setState] = useState<PublicState | null>(null);
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onCallRef = useRef(options.onCallEvent);
  onCallRef.current = options.onCallEvent;

  const optionsRef = useRef(options);
  optionsRef.current = options;
  const requestRef = useRef(0);

  const refresh = useCallback(async () => {
    const requestId = ++requestRef.current;
    try {
      const next = await (optionsRef.current.fetchState || api.getState)();
      // Ignora respostas atrasadas quando várias mudanças chegam juntas.
      if (requestId !== requestRef.current) return;
      setState(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar estado do servidor.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    let source: EventSource | null = null;
    let reconnectTimer: number | null = null;

    void refresh();

    const connect = () => {
      if (!active) return;
      source = new EventSource('/api/events');

      source.addEventListener('connected', () => {
        if (!active) return;
        setConnected(true);
        setError(null);
        void refresh();
      });

      source.addEventListener('state_changed', (ev) => {
        if (!active) return;
        if (optionsRef.current.fetchState) {
          void refresh();
          return;
        }
        try {
          const parsed = JSON.parse((ev as MessageEvent).data) as PublicState;
          setState(parsed);
          setLoading(false);
          setError(null);
        } catch {
          void refresh();
        }
      });

      source.addEventListener('call', (ev) => {
        if (!active) return;
        try {
          const parsed = JSON.parse((ev as MessageEvent).data) as CallEvent;
          onCallRef.current?.(parsed);
        } catch {
          // ignore malformed event
        }
      });

      source.onerror = () => {
        if (!active) return;
        setConnected(false);
        source?.close();
        source = null;
        if (reconnectTimer === null) {
          reconnectTimer = window.setTimeout(() => {
            reconnectTimer = null;
            connect();
          }, 2500);
        }
      };
    };

    connect();

    return () => {
      active = false;
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
      }
      source?.close();
    };
  }, [refresh]);

  return { state, loading, connected, error, refresh };
}
