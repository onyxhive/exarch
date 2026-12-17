use std::ptr::NonNull;

use block2::RcBlock;
use hive_core::hive::Hive;
use objc2_app_kit::{NSWorkspace, NSWorkspaceWillSleepNotification};
use objc2_foundation::NSNotification;

pub fn send_held_phone_alerts_before_sleep(hive: &Hive) {
    let hive = hive.clone();
    let before_sleep = RcBlock::new(move |_: NonNull<NSNotification>| hive.send_held_phone_alerts_now());
    let notifications = NSWorkspace::sharedWorkspace().notificationCenter();
    let observer = unsafe {
        notifications.addObserverForName_object_queue_usingBlock(
            Some(NSWorkspaceWillSleepNotification),
            None,
            None,
            &before_sleep,
        )
    };
    std::mem::forget(observer);
}
