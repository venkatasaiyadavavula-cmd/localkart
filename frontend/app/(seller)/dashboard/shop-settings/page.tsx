'use client';

import { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Loader2, MapPin } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useShop } from '@/hooks/use-shop';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/error-state';
import { WeeklyHoursEditor } from '@/components/shop/weekly-hours-editor';
import { ShopOpenBadge } from '@/components/shop/shop-open-badge';
import { DEFAULT_OPERATING_HOURS, type OperatingHours } from '@/types/shop-hours';
import { shopSchema } from '@/lib/validators/shop.schema';
import { getApiErrorMessage } from '@/lib/api/errors';
import { toShopLocation } from '@/lib/shop-coordinates';
import { LocationPicker } from '@/components/map/location-picker';
import { SellerDocumentUploadField } from '@/components/forms/seller-document-upload';
import { PRODUCT_IMAGE_ACCEPT } from '@/lib/utils/media';

type ShopFormData = z.infer<typeof shopSchema>;

export default function ShopSettingsPage() {
  const { data: shop, isLoading, isError, error, refetch, updateShop, updateHours, isSavingHours } = useShop(undefined, { sellerShop: true });
  const [isUpdating, setIsUpdating] = useState(false);
  const [operatingHours, setOperatingHours] = useState<OperatingHours>(DEFAULT_OPERATING_HOURS);
  const [hoursDirty, setHoursDirty] = useState(false);
  const [showLocationPicker, setShowLocationPicker] = useState(false);
  const [location, setLocation] = useState<{ lat: number; lng: number } | undefined>();
  const [locationDirty, setLocationDirty] = useState(false);
  const [documentUploads, setDocumentUploads] = useState<Set<string>>(new Set());
  const documentsUploading = documentUploads.size > 0;
  const setDocumentUploading = (field: string, uploading: boolean) => setDocumentUploads((current) => {
    const next = new Set(current);
    if (uploading) next.add(field); else next.delete(field);
    return next;
  });

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors, isDirty },
  } = useForm<ShopFormData>({
    resolver: zodResolver(shopSchema),
  });

  useEffect(() => {
    if (shop) {
      reset({
        name: shop.name,
        description: shop.description || '',
        address: shop.address,
        city: shop.city,
        state: shop.state,
        pincode: shop.pincode,
        contactPhone: shop.contactPhone,
        contactEmail: shop.contactEmail || '',
        deliveryCharge: shop.deliveryCharge,
        freeDeliveryAbove: shop.freeDeliveryAbove,
        fssaiLicense: shop.fssaiLicense || '',
        gstNumber: shop.gstNumber || '',
        panCard: shop.panCard || '',
        fssaiDocumentUrl: shop.fssaiDocumentUrl || '',
        gstDocumentUrl: shop.gstDocumentUrl || '',
        panDocumentUrl: shop.panDocumentUrl || '',
        shopPhotoUrl: shop.shopPhotoUrl || '',
      });
      setLocation(toShopLocation(shop.latitude, shop.longitude));
      setLocationDirty(false);
      setOperatingHours(shop.operatingHours || DEFAULT_OPERATING_HOURS);
      setHoursDirty(false);
    }
  }, [shop, reset]);

  const onSubmit = async (data: ShopFormData) => {
    if (documentsUploading) { toast.error('Please wait for your documents to finish uploading.'); return; }
    setIsUpdating(true);
    try {
      const updated = await updateShop({ ...data, ...(locationDirty && location ? { latitude: location.lat, longitude: location.lng } : {}) });
      setLocationDirty(false);
      toast.success(updated?.status === 'pending' ? 'Shop changes submitted for approval.' : 'Shop settings updated successfully');
    } catch (failure) {
      toast.error(getApiErrorMessage(failure, 'Failed to update shop settings. Please try again.'));
    } finally {
      setIsUpdating(false);
    }
  };

  const onSaveHours = async () => {
    try {
      await updateHours(operatingHours);
      setHoursDirty(false);
      toast.success('Operating hours saved');
    } catch (failure) {
      toast.error(getApiErrorMessage(failure, 'Failed to save operating hours. Please try again.'));
    }
  };

  const handleHoursChange = (hours: OperatingHours) => {
    setOperatingHours(hours);
    setHoursDirty(true);
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <Card>
          <CardContent className="p-6">
            <div className="space-y-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (isError) {
    return <ErrorState title="Could not load shop settings" message={getApiErrorMessage(error, 'Please retry loading your shop.')} onRetry={() => refetch()} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold text-foreground">Shop Settings</h1>
          <p className="text-muted-foreground">Manage your shop profile and preferences</p>
        </div>
        {shop && (
          <div className="flex flex-col items-end gap-1">
            <ShopOpenBadge isOpen={!!shop.isCurrentlyOpen} size="md" />
            {shop.statusMessage && (
              <p className="text-xs text-muted-foreground">{shop.statusMessage}</p>
            )}
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit(onSubmit)}>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="min-w-0 space-y-6 lg:col-span-2">
            <Card>
              <CardHeader>
                <CardTitle>Shop Information</CardTitle>
                <CardDescription>Basic details about your shop</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="name">Shop Name *</Label>
                  <Input id="name" {...register('name')} />
                  {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="description">Description</Label>
                  <Textarea id="description" {...register('description')} rows={3} />
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="contactPhone">Contact Phone *</Label>
                    <Input id="contactPhone" {...register('contactPhone')} placeholder="10-digit mobile" />
                    {errors.contactPhone && (
                      <p className="text-xs text-destructive">{errors.contactPhone.message}</p>
                    )}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="contactEmail">Contact Email</Label>
                    <Input id="contactEmail" type="email" {...register('contactEmail')} />
                    {errors.contactEmail && (
                      <p className="text-xs text-destructive">{errors.contactEmail.message}</p>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Address</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="address">Street Address *</Label>
                  <Textarea id="address" {...register('address')} rows={2} />
                  {errors.address && <p className="text-xs text-destructive">{errors.address.message}</p>}
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-2">
                    <Label htmlFor="city">City *</Label>
                    <Input id="city" {...register('city')} />
                    {errors.city && <p className="text-xs text-destructive">{errors.city.message}</p>}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="state">State *</Label>
                    <Input id="state" {...register('state')} />
                    {errors.state && <p className="text-xs text-destructive">{errors.state.message}</p>}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="pincode">Pincode *</Label>
                    <Input id="pincode" {...register('pincode')} />
                    {errors.pincode && <p className="text-xs text-destructive">{errors.pincode.message}</p>}
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Shop Location on Map</Label>
                  <Button type="button" variant="outline" className="w-full" onClick={() => setShowLocationPicker(true)}>
                    <MapPin className="mr-2 h-4 w-4" />{location ? 'Update Shop Pin' : 'Pin Your Shop Location'}
                  </Button>
                  {location ? <p className="text-xs text-muted-foreground">{location.lat.toFixed(5)}, {location.lng.toFixed(5)}</p> : null}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Documents (Optional)</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <SellerDocumentUploadField label="Shop photo" photoOnly accept={PRODUCT_IMAGE_ACCEPT} disabled={isUpdating} onUploadingChange={(uploading) => setDocumentUploading('photo', uploading)} value={watch('shopPhotoUrl') || undefined} onChange={(url) => setValue('shopPhotoUrl', url ?? '', { shouldDirty: true })} />
                <div className="space-y-2">
                  <Label htmlFor="fssaiLicense">FSSAI License number (optional)</Label>
                  <Input id="fssaiLicense" {...register('fssaiLicense')} />
                </div>
                <SellerDocumentUploadField label="FSSAI certificate (optional)" disabled={isUpdating} onUploadingChange={(uploading) => setDocumentUploading('fssai', uploading)} value={watch('fssaiDocumentUrl') || undefined} onChange={(url) => setValue('fssaiDocumentUrl', url ?? '', { shouldDirty: true })} />
                <div className="space-y-2">
                  <Label htmlFor="gstNumber">GST number (optional)</Label>
                  <Input id="gstNumber" {...register('gstNumber')} />
                  {errors.gstNumber && <p className="text-xs text-destructive">{errors.gstNumber.message}</p>}
                </div>
                <SellerDocumentUploadField label="GST certificate (optional)" disabled={isUpdating} onUploadingChange={(uploading) => setDocumentUploading('gst', uploading)} value={watch('gstDocumentUrl') || undefined} onChange={(url) => setValue('gstDocumentUrl', url ?? '', { shouldDirty: true })} />
                <div className="space-y-2">
                  <Label htmlFor="panCard">PAN (optional)</Label>
                  <Input id="panCard" {...register('panCard')} />
                  {errors.panCard && <p className="text-xs text-destructive">{errors.panCard.message}</p>}
                </div>
                <SellerDocumentUploadField label="PAN card scan (optional)" disabled={isUpdating} onUploadingChange={(uploading) => setDocumentUploading('pan', uploading)} value={watch('panDocumentUrl') || undefined} onChange={(url) => setValue('panDocumentUrl', url ?? '', { shouldDirty: true })} />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Weekly Operating Hours</CardTitle>
                <CardDescription>
                  Set your regular schedule. Use the dashboard toggle for instant open/close overrides.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <WeeklyHoursEditor value={operatingHours} onChange={handleHoursChange} />
                <Button
                  type="button"
                  onClick={onSaveHours}
                  disabled={!hoursDirty || isSavingHours}
                >
                  {isSavingHours ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  Save Hours
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Delivery Settings</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="deliveryCharge">Delivery Charge (₹)</Label>
                    <Input id="deliveryCharge" type="number" {...register('deliveryCharge')} />
                    {errors.deliveryCharge && (
                      <p className="text-xs text-destructive">{errors.deliveryCharge.message}</p>
                    )}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="freeDeliveryAbove">Free Delivery Above (₹)</Label>
                    <Input id="freeDeliveryAbove" type="number" {...register('freeDeliveryAbove')} />
                    {errors.freeDeliveryAbove && (
                      <p className="text-xs text-destructive">{errors.freeDeliveryAbove.message}</p>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="min-w-0 space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Save Changes</CardTitle>
              </CardHeader>
              <CardContent>
                <Button type="submit" className="w-full" disabled={(!isDirty && !locationDirty) || isUpdating || documentsUploading}>
                  {isUpdating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  Save Profile
                </Button>
              </CardContent>
            </Card>
          </div>
        </div>
      </form>
      {showLocationPicker && <LocationPicker open={showLocationPicker} onClose={() => setShowLocationPicker(false)} onSelect={(lat, lng) => { setLocation({ lat, lng }); setLocationDirty(true); setShowLocationPicker(false); }} defaultLocation={location} title="Select Shop Location" searchCity={watch('city')} searchState={watch('state')} requireSelection />}
    </div>
  );
}
