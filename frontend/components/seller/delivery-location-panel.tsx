'use client';

import { useState, useEffect, useRef } from 'react';
import { MapPin, Navigation, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ordersApi } from '@/lib/api/orders';
import { staffWorkApi } from '@/lib/api/staff-work';
import { geolocationErrorMessage, requestCurrentLocation, toGeolocationFailure, type Coordinates } from '@/lib/geolocation';
import { LocationPicker } from '@/components/map/location-picker';

interface DeliveryLocationPanelProps {
  orderId: string;
  staffName?: string | null;
  staffPhone?: string | null;
  onLocationUpdated?: () => void;
}

export function DeliveryLocationPanel({
  orderId,
  staffName: initialName,
  staffPhone: initialPhone,
  onLocationUpdated,
}: DeliveryLocationPanelProps) {
  const [staffName, setStaffName] = useState(initialName ?? '');
  const [staffPhone, setStaffPhone] = useState(initialPhone ?? '');
  const [isSharing, setIsSharing] = useState(false);
  const [lastUpdate, setLastUpdate] = useState<string | null>(null);
  const [isAutoSharing, setIsAutoSharing] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [lastCoordinates, setLastCoordinates] = useState<Coordinates | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const sharingRef = useRef(false);

  useEffect(() => {
    setStaffName(initialName ?? '');
    setStaffPhone(initialPhone ?? '');
  }, [initialName, initialPhone]);

  const clearAutoSharing = () => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    setIsAutoSharing(false);
  };

  const shareCoordinates = async (coords: Coordinates, silent = false, manual = false) => {
    try {
      const isStaff = !!localStorage.getItem('staffAccessToken');
      const payload = { ...coords, staffName: staffName || undefined, staffPhone: staffPhone || undefined };
      if (isStaff) await staffWorkApi.updateDeliveryLocation(orderId, payload);
      else await ordersApi.updateDeliveryLocation(orderId, payload);
      setLastCoordinates(coords);
      setLocationError(null);
      setLastUpdate(new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }));
      onLocationUpdated?.();
      if (!silent) toast.success(manual ? 'Manual location shared; live tracking is off.' : '📍 Location shared with customer');
      return true;
    } catch {
      const message = 'Could not share your location. Please try again or select a location manually.';
      setLocationError(message);
      if (!silent) toast.error(message);
      return false;
    }
  };

  const shareLocation = async (silent = false) => {
    if (sharingRef.current) return false;
    sharingRef.current = true;
    setIsSharing(true);
    setLocationError(null);
    try {
      const coords = await requestCurrentLocation();
      return await shareCoordinates(coords, silent);
    } catch (error) {
      const failure = toGeolocationFailure(error);
      const message = geolocationErrorMessage(failure, 'You can select a location manually below.');
      setLocationError(message);
      if (!silent) toast.error(message);
      if (failure.code === 'permission-denied' || failure.code === 'unsupported') clearAutoSharing();
      return false;
    } finally {
      sharingRef.current = false;
      setIsSharing(false);
    }
  };

  const shareManualLocation = async (latitude: number, longitude: number) => {
    clearAutoSharing();
    if (sharingRef.current) return;
    sharingRef.current = true;
    setIsSharing(true);
    try {
      await shareCoordinates({ latitude, longitude }, false, true);
    } finally {
      sharingRef.current = false;
      setIsSharing(false);
    }
  };

  const startLiveSharing = async () => {
    if (intervalRef.current || sharingRef.current) return;
    setIsAutoSharing(true);
    if (await shareLocation()) {
      intervalRef.current = setInterval(() => { void shareLocation(true); }, 30000);
      toast.success('Live location sharing started (every 30s)');
    } else {
      setIsAutoSharing(false);
    }
  };

  const stopLiveSharing = () => {
    clearAutoSharing();
    toast.info('Live sharing stopped');
  };

  useEffect(() => () => { if (intervalRef.current) clearInterval(intervalRef.current); }, []);

  return (
    <div className="mt-3 space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3">
      <div className="flex items-center gap-2">
        <Navigation className="h-4 w-4 text-emerald-600" />
        <p className="text-xs font-bold text-emerald-800">Live GPS Tracking</p>
        {lastUpdate && (
          <span className="ml-auto text-[10px] font-semibold text-emerald-600">Updated {lastUpdate}</span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Input
          placeholder="Delivery staff name"
          value={staffName}
          onChange={(e) => setStaffName(e.target.value)}
          className="h-9 rounded-xl bg-white text-xs"
        />
        <Input
          placeholder="Staff phone"
          value={staffPhone}
          onChange={(e) => setStaffPhone(e.target.value)}
          className="h-9 rounded-xl bg-white text-xs"
        />
      </div>

      <div className="flex gap-2">
        <Button
          onClick={() => { void shareLocation(); }}
          disabled={isSharing}
          className="h-10 flex-1 rounded-xl bg-emerald-600 text-xs font-bold hover:bg-emerald-700"
        >
          {isSharing ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <MapPin className="mr-1 h-3 w-3" />}
          Share Location
        </Button>
        <Button
          onClick={() => { void startLiveSharing(); }}
          disabled={isSharing || isAutoSharing}
          variant="outline"
          className="h-10 flex-1 rounded-xl border-emerald-300 text-xs font-bold text-emerald-700"
        >
          Auto (30s)
        </Button>
        {isAutoSharing && (
          <Button onClick={stopLiveSharing} variant="ghost" className="h-10 rounded-xl text-xs text-gray-500">
            Stop
          </Button>
        )}
      </div>
      {locationError && <p role="alert" className="text-xs text-destructive">{locationError}</p>}
      <button
        type="button"
        onClick={() => { clearAutoSharing(); setShowPicker(true); }}
        disabled={isSharing}
        className="text-xs font-semibold text-emerald-700 underline underline-offset-2 disabled:opacity-50"
      >
        Select location manually
      </button>
      <p className="text-[10px] text-emerald-700/70">
        Customer can see your live location on their tracking screen. A manual selection is shared once, not live.
      </p>
      {showPicker && (
        <LocationPicker
          open={showPicker}
          onClose={() => setShowPicker(false)}
          onSelect={(latitude, longitude) => { void shareManualLocation(latitude, longitude); }}
          defaultLocation={lastCoordinates ? { lat: lastCoordinates.latitude, lng: lastCoordinates.longitude } : undefined}
        />
      )}
    </div>
  );
}
