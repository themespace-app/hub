//! What a menu or an icon opens: the hub, from the `themespace` beside it. On Windows that
//! one is for terminals, and would bring a terminal's window along.
#![cfg_attr(windows, windows_subsystem = "windows")]
use std::{
    env, io,
    process::{Command, ExitCode},
};

fn main() -> ExitCode {
    match open() {
        Ok(code) => code,
        Err(error) => {
            eprintln!("Couldn't open the hub: {error}.");
            ExitCode::FAILURE
        }
    }
}

fn open() -> io::Result<ExitCode> {
    let program =
        env::current_exe()?.with_file_name(format!("themespace{}", env::consts::EXE_SUFFIX));
    let mut command = Command::new(program);
    command.args(env::args_os().skip(1));
    // An AppImage is one file, so an app's plugin asks this one, and that's passed on.
    if env::args_os().len() < 2 {
        command.arg("hub");
    }
    run(command)
}

#[cfg(unix)]
fn run(mut command: Command) -> io::Result<ExitCode> {
    Err(std::os::unix::process::CommandExt::exec(&mut command))
}

#[cfg(windows)]
fn run(mut command: Command) -> io::Result<ExitCode> {
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    std::os::windows::process::CommandExt::creation_flags(&mut command, CREATE_NO_WINDOW);
    let done = command.status()?;
    Ok(if done.success() {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    })
}
