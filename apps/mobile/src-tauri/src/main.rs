// The phone build enters through `run` in lib.rs; this lets `cargo check` build it on a computer too.
fn main() {
    biomarker_tracker_mobile_lib::run()
}
