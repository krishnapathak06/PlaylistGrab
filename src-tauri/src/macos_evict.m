#import <Foundation/Foundation.h>

/// Returns:
///   1  if ubiquitous item is uploaded and not currently uploading
///   0  if ubiquitous item is still uploading or not yet uploaded
///  -1  if not a ubiquitous item or error reading resource values
int pg_check_ubiquitous_uploaded(const char *path) {
    @autoreleasepool {
        if (path == NULL) return -1;
        NSString *nsPath = [NSString stringWithUTF8String:path];
        if (!nsPath) return -1;
        NSURL *url = [NSURL fileURLWithPath:nsPath];
        [url removeAllCachedResourceValues];

        NSNumber *isUbiquitous = nil;
        if (![url getResourceValue:&isUbiquitous forKey:NSURLIsUbiquitousItemKey error:nil] || ![isUbiquitous boolValue]) {
            return -1;
        }

        NSNumber *isUploaded = nil;
        NSNumber *isUploading = nil;
        [url getResourceValue:&isUploaded forKey:NSURLUbiquitousItemIsUploadedKey error:nil];
        [url getResourceValue:&isUploading forKey:NSURLUbiquitousItemIsUploadingKey error:nil];

        if ([isUploaded boolValue] && ![isUploading boolValue]) {
            return 1;
        }
        return 0;
    }
}

/// Evicts the local copy of a ubiquitous (FileProvider) item. Returns 0 on success, -1 on failure.
int pg_evict_ubiquitous_item(const char *path) {
    @autoreleasepool {
        if (path == NULL) return -1;
        NSString *nsPath = [NSString stringWithUTF8String:path];
        if (!nsPath) return -1;
        NSURL *url = [NSURL fileURLWithPath:nsPath];
        NSError *error = nil;
        BOOL ok = [[NSFileManager defaultManager] evictUbiquitousItemAtURL:url error:&error];
        return ok ? 0 : -1;
    }
}
