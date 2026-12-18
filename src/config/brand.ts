export interface BrandConfig {
  brandName: string;
  supportEmail: string;
  supportPhone: string;
}

export const BRAND_LOGO_URL = '/assets/aistudio/image_d1271b82.png';

export const DEFAULT_BRAND_CONFIG: BrandConfig = {
  brandName: import.meta.env.VITE_BRAND_NAME || 'BandiShuru',
  supportEmail: 'dispatch@bandishuru.example',
  supportPhone: '+91 40 4890 2200',
};
