export interface DeviceFirmware {
  deviceType: string;
  hash: string | null;
  lastSeen: number | null; // ms epoch
}
