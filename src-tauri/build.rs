fn main() {
    #[cfg(target_os = "macos")]
    {
        cc::Build::new()
            .file("src/macos_evict.m")
            .flag("-fobjc-arc")
            .compile("macos_evict");
        println!("cargo:rustc-link-lib=framework=Foundation");
        println!("cargo:rerun-if-changed=src/macos_evict.m");
    }

    tauri_build::build()
}
