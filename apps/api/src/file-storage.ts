import { v2 as cloudinary } from 'cloudinary';
import { config } from './config.js';

export interface FileStorage {
  authorizeUpload(publicId: string): {
    cloudName: string;
    apiKey: string;
    params: Record<string, string | number | boolean>;
    signature: string;
  };
  inspect(publicId: string): Promise<{ bytes: number; format: string }>;
  remove(publicId: string): Promise<void>;
  downloadUrl(publicId: string, format: string): string;
}

class CloudinaryStorage implements FileStorage {
  constructor(
    private cloudName: string,
    private apiKey: string,
    private secret: string,
  ) {
    cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: secret, secure: true });
  }
  authorizeUpload(publicId: string) {
    const params = {
      timestamp: Math.floor(Date.now() / 1000),
      public_id: publicId,
      type: 'authenticated',
      overwrite: false,
      allowed_formats: 'pdf,png,jpg,jpeg',
    };
    return {
      cloudName: this.cloudName,
      apiKey: this.apiKey,
      params,
      signature: cloudinary.utils.api_sign_request(params, this.secret),
    };
  }
  async inspect(publicId: string) {
    const resource = await cloudinary.api.resource(publicId, {
      type: 'authenticated',
      resource_type: 'image',
    });
    return { bytes: resource.bytes as number, format: resource.format as string };
  }
  async remove(publicId: string) {
    await cloudinary.uploader.destroy(publicId, { type: 'authenticated', resource_type: 'image' });
  }
  downloadUrl(publicId: string, format: string) {
    return cloudinary.utils.private_download_url(publicId, format, {
      type: 'authenticated',
      resource_type: 'image',
      expires_at: Math.floor(Date.now() / 1000) + 120,
    });
  }
}

// An unconfigured provider is explicit. Text and URL submissions remain available.
export const fileStorage: FileStorage | null =
  config.CLOUDINARY_CLOUD_NAME && config.CLOUDINARY_API_KEY && config.CLOUDINARY_API_SECRET
    ? new CloudinaryStorage(
        config.CLOUDINARY_CLOUD_NAME,
        config.CLOUDINARY_API_KEY,
        config.CLOUDINARY_API_SECRET,
      )
    : null;
