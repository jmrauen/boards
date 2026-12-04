/*
 * Ersatz für `axios-logger` (~28 KB inkl. chalk/color-convert).
 * Der ChurchTools-Client ruft diese Funktionen nur bei aktiviertem Logging
 * auf (activateLogging); Boards schaltet das nie ein. Damit sich bei
 * versehentlichem Einschalten nichts ändert, reichen die Funktionen die
 * Werte unverändert durch.
 */
import type { AxiosError, AxiosResponse, InternalAxiosRequestConfig } from 'axios';

export const requestLogger = (config: InternalAxiosRequestConfig) => config;
export const responseLogger = (response: AxiosResponse) => response;
export const errorLogger = (error: AxiosError) => Promise.reject(error);
export const setGlobalConfig = () => undefined;
