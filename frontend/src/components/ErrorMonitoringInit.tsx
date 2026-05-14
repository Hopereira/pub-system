'use client';

import { useEffect } from 'react';
import { setupGlobalClientErrorHandlers } from '@/lib/client-error-reporter';

export function ErrorMonitoringInit() {
  useEffect(() => {
    setupGlobalClientErrorHandlers();
  }, []);

  return null;
}
