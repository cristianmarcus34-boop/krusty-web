// components/LocationPicker.tsx - VERSIÓN COMPLETA TIPADA CON FALLBACK MANUAL
'use client';

import { useState, useRef, useCallback, useEffect, memo } from 'react';
import { GoogleMap, Marker } from '@react-google-maps/api';
import { useGoogleMaps } from '@/lib/googleMapsLoader';

declare global {
    interface Window {
        gm_authFailure?: () => void;
    }
}

const mapContainerStyle = {
    width: '100%',
    height: '280px',
};

const defaultCenter = {
    lat: -34.776528,
    lng: -58.292194,
};

const options: google.maps.MapOptions = {
    disableDefaultUI: true,
    zoomControl: true,
    streetViewControl: false,
    mapTypeControl: false,
    fullscreenControl: false,
};

interface LocationPickerProps {
    onLocationSelect: (direccion: string, lat: number, lng: number) => void;
    initialDireccion?: string;
    onMapsUnavailable?: () => void;
}

function LocationPicker({
    onLocationSelect,
    initialDireccion = '',
    onMapsUnavailable,
}: LocationPickerProps) {
    const { isLoaded, loadError } = useGoogleMaps();
    const [map, setMap] = useState<google.maps.Map | null>(null);
    const [marker, setMarker] = useState<google.maps.LatLngLiteral | null>(null);
    const [direccion, setDireccion] = useState(initialDireccion);
    const [suggestions, setSuggestions] = useState<google.maps.places.PlacePrediction[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const [searchError, setSearchError] = useState(false);
    const [mapsBlocked, setMapsBlocked] = useState(false);
    const [manualMode, setManualMode] = useState(false);

    const isMountedRef = useRef(true);
    const searchRequestRef = useRef(0);
    const geocoderRef = useRef<google.maps.Geocoder | null>(null);
    const mapInstanceRef = useRef<google.maps.Map | null>(null);

    const mapsUnavailable = Boolean(loadError) || mapsBlocked;

    useEffect(() => {
        isMountedRef.current = true;
        return () => {
            isMountedRef.current = false;
            if (mapInstanceRef.current && typeof google !== 'undefined' && google.maps?.event) {
                try {
                    google.maps.event.clearInstanceListeners(mapInstanceRef.current);
                } catch {
                    // Silencioso
                }
            }
        };
    }, []);

    useEffect(() => {
        if (typeof window === 'undefined') return;

        const prevHandler = window.gm_authFailure;
        window.gm_authFailure = () => {
            if (isMountedRef.current) {
                setMapsBlocked(true);
                setManualMode(true);
                setSuggestions([]);
                setIsSearching(false);
            }
            onMapsUnavailable?.();
            if (typeof prevHandler === 'function') {
                prevHandler();
            }
        };

        return () => {
            window.gm_authFailure = prevHandler;
        };
    }, [onMapsUnavailable]);

    useEffect(() => {
        if (loadError) {
            setMapsBlocked(true);
            setManualMode(true);
            onMapsUnavailable?.();
        }
    }, [loadError, onMapsUnavailable]);

    useEffect(() => {
        if (!isLoaded || mapsUnavailable) return;
        try {
            geocoderRef.current = new google.maps.Geocoder();
        } catch {
            geocoderRef.current = null;
        }
    }, [isLoaded, mapsUnavailable]);

    const onLoad = useCallback((mapInstance: google.maps.Map) => {
        mapInstanceRef.current = mapInstance;
        if (isMountedRef.current) {
            setMap(mapInstance);
        }
    }, []);

    const geocodeLocation = useCallback(
        (lat: number, lng: number) => {
            if (!geocoderRef.current || mapsUnavailable) return;

            geocoderRef.current.geocode(
                { location: { lat, lng } },
                (results: google.maps.GeocoderResult[] | null, status: google.maps.GeocoderStatus) => {
                    if (status === 'OK' && results && results[0] && isMountedRef.current) {
                        const formatted = results[0].formatted_address;
                        setDireccion(formatted);
                        onLocationSelect(formatted, lat, lng);
                    }
                }
            );
        },
        [onLocationSelect, mapsUnavailable]
    );

    const onMarkerDragEnd = useCallback(
        (event: google.maps.MapMouseEvent) => {
            if (event.latLng && isMountedRef.current) {
                const lat = event.latLng.lat();
                const lng = event.latLng.lng();
                setMarker({ lat, lng });
                geocodeLocation(lat, lng);
            }
        },
        [geocodeLocation]
    );

    const handleMapClick = useCallback(
        (event: google.maps.MapMouseEvent) => {
            if (event.latLng && isMountedRef.current) {
                const lat = event.latLng.lat();
                const lng = event.latLng.lng();
                setMarker({ lat, lng });
                geocodeLocation(lat, lng);
            }
        },
        [geocodeLocation]
    );

    const buscarSugerencias = useCallback(
        async (input: string) => {
            const requestId = ++searchRequestRef.current;

            if (mapsUnavailable || manualMode || input.trim().length < 3 || !isMountedRef.current) {
                setSuggestions([]);
                setSearchError(false);
                setIsSearching(false);
                return;
            }

            if (
                typeof google === 'undefined' ||
                !google.maps?.places?.AutocompleteSuggestion?.fetchAutocompleteSuggestions
            ) {
                setMapsBlocked(true);
                setManualMode(true);
                return;
            }

            setIsSearching(true);
            setSearchError(false);

            try {
                const { suggestions: results } =
                    await google.maps.places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
                        input: input.trim(),
                        includedRegionCodes: ['ar'],
                        includedPrimaryTypes: ['street_address', 'route', 'premise'],
                    });

                if (isMountedRef.current && requestId === searchRequestRef.current) {
                    setSuggestions(
                        results.flatMap(({ placePrediction }) =>
                            placePrediction ? [placePrediction] : []
                        )
                    );
                }
            } catch (error: unknown) {
                const message = error instanceof Error ? error.message : String(error);
                if (
                    message.includes('Permission denied') ||
                    message.includes('BILLING_NOT_ENABLED') ||
                    message.includes('403')
                ) {
                    if (isMountedRef.current) {
                        setMapsBlocked(true);
                        setManualMode(true);
                        setSuggestions([]);
                        setSearchError(false);
                    }
                    onMapsUnavailable?.();
                } else if (isMountedRef.current && requestId === searchRequestRef.current) {
                    setSuggestions([]);
                    setSearchError(true);
                }
            } finally {
                if (isMountedRef.current && requestId === searchRequestRef.current) {
                    setIsSearching(false);
                }
            }
        },
        [mapsUnavailable, manualMode, onMapsUnavailable]
    );

    const handleInputChange = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => {
            const value = e.target.value;
            setDireccion(value);
            onLocationSelect(value, marker?.lat ?? 0, marker?.lng ?? 0);

            if (!mapsUnavailable && !manualMode) {
                buscarSugerencias(value);
            }
        },
        [buscarSugerencias, manualMode, mapsUnavailable, marker?.lat, marker?.lng, onLocationSelect]
    );

    const handleSelectSuggestion = useCallback(
        async (prediction: google.maps.places.PlacePrediction) => {
            try {
                const place = prediction.toPlace();
                const { place: placeDetails } = await place.fetchFields({
                    fields: ['location', 'formattedAddress'],
                });
                const location = placeDetails.location;
                if (!location || !isMountedRef.current) {
                    setSearchError(true);
                    return;
                }

                const lat = location.lat();
                const lng = location.lng();
                const selectedAddress = placeDetails.formattedAddress || prediction.text.toString();

                setMarker({ lat, lng });
                setDireccion(selectedAddress);
                setSuggestions([]);
                setSearchError(false);
                onLocationSelect(selectedAddress, lat, lng);

                if (map) {
                    map.panTo({ lat, lng });
                    map.setZoom(15);
                }
            } catch {
                if (isMountedRef.current) {
                    setSearchError(true);
                }
            }
        },
        [map, onLocationSelect]
    );

    if (!isLoaded && !mapsUnavailable) {
        return (
            <div className="flex items-center justify-between gap-3 p-3.5 bg-zinc-100 dark:bg-zinc-800 rounded-xl border border-zinc-200 dark:border-zinc-700">
                <div className="flex items-center gap-2.5">
                    <div className="w-4 h-4 border-2 border-[#DA291C] border-t-transparent rounded-full animate-spin" />
                    <span className="font-semibold text-xs text-zinc-600 dark:text-zinc-300">
                        Cargando mapa...
                    </span>
                </div>
                <button
                    type="button"
                    onClick={() => setManualMode(true)}
                    className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                    Escribir manual
                </button>
            </div>
        );
    }

    if (mapsUnavailable || manualMode) {
        return (
            <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                        {mapsUnavailable
                            ? 'Mapa no disponible (sin facturación/API). Ingresá tu dirección manual:'
                            : 'Modo dirección manual:'}
                    </span>
                    {!mapsUnavailable && (
                        <button
                            type="button"
                            onClick={() => setManualMode(false)}
                            className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                            Usar mapa
                        </button>
                    )}
                </div>

                <input
                    type="text"
                    placeholder="Calle, altura, piso/depto o localidad..."
                    value={direccion}
                    onChange={handleInputChange}
                    className="w-full bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 focus:border-[#FFBC0D] p-3 rounded-xl font-bold text-xs sm:text-sm outline-none dark:text-white"
                />

                {direccion.trim().length > 0 && (
                    <div className="bg-emerald-50 dark:bg-emerald-950/30 px-3 py-2 rounded-xl border border-emerald-200 dark:border-emerald-800">
                        <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                            📍 Dirección manual: {direccion}
                        </p>
                    </div>
                )}
            </div>
        );
    }

    return (
        <div className="space-y-3">
            <div className="flex justify-end">
                <button
                    type="button"
                    onClick={() => {
                        setManualMode(true);
                        setSuggestions([]);
                    }}
                    className="text-[11px] font-bold text-zinc-500 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
                >
                    Escribir dirección manualmente
                </button>
            </div>

            <div className="relative">
                <input
                    type="text"
                    placeholder="Escribí tu dirección o mové el pin en el mapa..."
                    value={direccion}
                    onChange={handleInputChange}
                    className="w-full bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 p-3 rounded-xl font-bold text-xs uppercase outline-none focus:border-[#FFBC0D] dark:text-white"
                />

                {(suggestions.length > 0 || isSearching || searchError) && (
                    <ul className="absolute z-50 w-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 mt-1 rounded-xl max-h-60 overflow-y-auto shadow-lg">
                        {suggestions.map((prediction) => (
                            <li
                                key={prediction.placeId}
                                onClick={() => handleSelectSuggestion(prediction)}
                                className="p-3 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer font-bold text-xs border-b border-zinc-100 dark:border-zinc-800 last:border-0 transition-colors"
                            >
                                {prediction.text.toString()}
                            </li>
                        ))}
                        {isSearching && (
                            <li className="p-3 text-center text-zinc-400 font-bold text-xs">
                                🔍 Buscando...
                            </li>
                        )}
                        {searchError && (
                            <li className="p-3 text-center text-red-500 font-bold text-xs">
                                No se pudo buscar esa dirección. Probá de nuevo o pasá a dirección manual.
                            </li>
                        )}
                        {!isSearching &&
                            !searchError &&
                            suggestions.length === 0 &&
                            direccion.trim().length >= 3 && (
                                <li className="p-3 text-center text-zinc-400 font-bold text-xs">
                                    No encontramos direcciones. Probá agregar calle y altura.
                                </li>
                            )}
                    </ul>
                )}
            </div>

            <div className="relative w-full h-[280px] rounded-2xl overflow-hidden border border-zinc-200 dark:border-zinc-800">
                <GoogleMap
                    mapContainerStyle={mapContainerStyle}
                    center={marker || defaultCenter}
                    zoom={14}
                    onLoad={onLoad}
                    onClick={handleMapClick}
                    options={options}
                >
                    {marker && (
                        <Marker
                            position={marker}
                            draggable
                            onDragEnd={onMarkerDragEnd}
                            icon={{
                                url: '/images/krusty-marker.png',
                                scaledSize: new google.maps.Size(40, 40),
                                origin: new google.maps.Point(0, 0),
                                anchor: new google.maps.Point(20, 40),
                            }}
                        />
                    )}
                </GoogleMap>

                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 bg-zinc-950/80 text-white text-[10px] font-bold px-3.5 py-1.5 rounded-full backdrop-blur-sm">
                    📍 Arrastrá el pin o tocá el mapa para ubicarte
                </div>
            </div>

            {direccion && (
                <div className="bg-emerald-50 dark:bg-emerald-950/30 p-3 rounded-xl border border-emerald-200 dark:border-emerald-800">
                    <p className="text-[10px] font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-widest">
                        📍 Dirección seleccionada
                    </p>
                    <p className="font-bold text-sm text-emerald-900 dark:text-emerald-300 mt-1">
                        {direccion}
                    </p>
                </div>
            )}
        </div>
    );
}

export default memo(LocationPicker);