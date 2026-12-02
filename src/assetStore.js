/** Compatibility facade. Views only call the stable public methods below. */
import {renderSlotImage} from './imageTransforms';
import {GALLERY_CATEGORIES} from './galleryCategories.js';
import {CLOUD,request,SUPABASE_URL,downloadStorageFile} from './infrastructure/supabase/client.js';
import {getSession,signOut,signIn,verifyAdmin,validSession} from './services/adminAuthService.js';
import {ASSET_SLOTS,DEFAULT_IMAGE} from './models/assetSlotCatalog.js';
import {createLocalAssetRepository} from './repositories/localAssetRepository.js';
import {createCloudAssetRepository} from './repositories/cloudAssetRepository.js';
import {createAssetService} from './services/assetService.js';
import {compressImage,blobToDataUrl,makeImageId} from './services/imageUploadService.js';
export {CLOUD,request,downloadStorageFile,getSession,signOut,signIn,verifyAdmin,validSession};
export {ASSET_SLOTS,DEFAULT_IMAGE,compressImage};
const repository=CLOUD
 ?createCloudAssetRepository({request,validSession,supabaseUrl:SUPABASE_URL})
 :createLocalAssetRepository({encodeImage:blobToDataUrl});
const assets=createAssetService({
 repository,slots:ASSET_SLOTS,categories:GALLERY_CATEGORIES,defaultImage:DEFAULT_IMAGE,
 renderSlotImage,compressImage,makeImageId,
 // Late import prevents an assets -> configuration dependency cycle during boot.
 getGameConfig:async()=>{const {loadGameConfig}=await import('./gameFeatures');return loadGameConfig();},
});
export const {loadAssets,loadGallery,loadAssignments,loadAssignmentTransforms,saveAssignment,deleteImage,updateImageCategory,uploadImage}=assets;
