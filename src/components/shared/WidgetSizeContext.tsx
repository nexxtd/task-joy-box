import React, { createContext, useContext } from 'react';

export interface WidgetSizeInfo {
  width: number;
  height: number;
  isCompactHeight: boolean;
  isCompactWidth: boolean;
  isCompact: boolean;
  isLarge: boolean;
}

const DEFAULT_SIZE: WidgetSizeInfo = {
  width: 6,
  height: 5,
  isCompactHeight: false,
  isCompactWidth: false,
  isCompact: false,
  isLarge: false,
};

const WidgetSizeContext = createContext<WidgetSizeInfo>(DEFAULT_SIZE);

export const WidgetSizeProvider: React.FC<{ w: number; h: number; children: React.ReactNode }> = ({
  w,
  h,
  children,
}) => {
  const value: WidgetSizeInfo = {
    width: w,
    height: h,
    isCompactHeight: h <= 2,
    isCompactWidth: w <= 4,
    isCompact: h <= 2 || w <= 4,
    isLarge: w >= 8 || h >= 6,
  };
  return <WidgetSizeContext.Provider value={value}>{children}</WidgetSizeContext.Provider>;
};

export function useWidgetSize(): WidgetSizeInfo {
  return useContext(WidgetSizeContext);
}

