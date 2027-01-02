//! On Windows a program has its icon inside, which its shortcuts show.
fn main() {
    println!("cargo:rerun-if-changed=packaging/icon.ico");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let mut about = winresource::WindowsResource::new();
        about.set_icon("packaging/icon.ico");
        about.set("ProductName", "ThemeSpace Hub");
        about.set("FileDescription", "ThemeSpace Hub");
        about.compile().expect("the icon goes in");
    }
}
