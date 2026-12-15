import { useState, useCallback, useRef } from 'react';
import {
  requestCurrentLocation,
  toGeolocationFailure,
  type Coordinates,
  type GeolocationFailureCode,
} from '@/lib/geolocation';

interface GeolocationState {
  latitude: number | null;
  longitude: number | null;
  error: string | null;
  errorCode: GeolocationFailureCode | null;
  loading: boolean;
}

const initialState: GeolocationState = {
  latitude: null,
  longitude: null,
  error: null,
  errorCode: null,
  loading: false,
};

export function useGeolocation() {
  const [state, setState] = useState<GeolocationState>(initialState);
  const requestId = useRef(0);

  const detectLocation = useCallback(async (): Promise<Coordinates> => {
    const id = ++requestId.current;
    setState((prev) => ({ ...prev, loading: true, error: null, errorCode: null }));
    try {
      const coords = await requestCurrentLocation();
      if (id === requestId.current) setState({ ...coords, error: null, errorCode: null, loading: false });
      return coords;
    } catch (error) {
      const failure = toGeolocationFailure(error);
      if (id === requestId.current) {
        setState({ ...initialState, error: failure.message, errorCode: failure.code });
      }
      throw failure;
    }
  }, []);

  const resetLocation = useCallback(() => {
    requestId.current++;
    setState(initialState);
  }, []);

  return { ...state, detectLocation, resetLocation };
}
