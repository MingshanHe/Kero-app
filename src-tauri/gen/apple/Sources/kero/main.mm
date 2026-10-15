#include "bindings/bindings.h"

// KeroBridge.swift: hands the Swift helpers (sign-in sheet, widget) to Rust.
extern "C" void kero_bridge_register(void);

int main(int argc, char * argv[]) {
	kero_bridge_register();
	ffi::start_app();
	return 0;
}
