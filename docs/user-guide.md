# User guide

This guide walks through every function of the app. Screenshots come from the built-in simulator.

- [1. Connecting the programmer](#1-connecting-the-programmer)
- [2. Choosing a chip](#2-choosing-a-chip)
- [3. Inserting the chip](#3-inserting-the-chip)
- [4. Reading a chip](#4-reading-a-chip)
- [5. Writing and verifying](#5-writing-and-verifying)
- [6. The hex view](#6-the-hex-view)
- [7. Settings and language](#7-settings-and-language)
- [8. Updates](#8-updates)
- [9. Trying it without hardware](#9-trying-it-without-hardware)
- [10. When something goes wrong](#10-when-something-goes-wrong)

## 1. Connecting the programmer

Plug in the T48 with a USB cable. The top right of the window shows the state:

- **T48 connected**, with its firmware version: ready.
- **No T48 found**, with a hint. The usual causes: the cable is not plugged in, or another program
  (the vendor tool, or `minipro`) is using the programmer. Close it and press **Check again**.

The app only talks to the programmer while a job runs, so you can keep other programs installed.

## 2. Choosing a chip

The left panel lists the chips the T48 supports. Type part of the name, for example `24LC64`, and
narrow the list with **Manufacturer**, **Package** and **Support**.

![Chip picker and details](img/01-main.png)

Each chip carries a **support badge** (hardware-verified, trace-verified, experimental, listed only).
Read it before writing: the lower the level, the more careful you should be. See
[how much to trust a chip](../README.md#how-much-to-trust-a-chip).

A plain name (such as `24LC64`) exists for several manufacturers. Pick the entry of your
manufacturer, or the one your chip's markings match. In the command line the full id
`MICROCHIP memory/24LC64` removes any doubt.

## 3. Inserting the chip

The **How to insert the chip** graphic on the right shows the ZIF socket, the lever, and the chip with
**pin 1** marked. Open the lever and insert the chip at the **lower end of the socket**, away from the
lever, with the **notch and pin 1 at that end** (pin 1 is the bottom right pin). Then close the lever.
This is the same convention as the IC symbol printed next to the socket on the programmer.

- **DIP chips** go straight into the socket.
- **Surface-mount chips** (SOIC, TSSOP, ...) need an adapter or the ISP connector. The graphic
  says so instead of drawing a socket position.

![Surface-mount packages need an adapter](img/08-adapter-package.png)

> The placement is confirmed on the real programmer for **DIP8** chips. For other packages the graphic
> uses the same rule but shows an amber note *"Placement not verified"* until it is confirmed. Always
> compare it with the markings printed on your programmer.

## 4. Reading a chip

Select the chip and press **Read chip**. A progress bar shows the work, and **Cancel** stops it
safely (the chip is powered down). The result appears in the hex view, and **Save as…** stores it in a file.

![Reading a chip](img/02-read-hex.png)

## 5. Writing and verifying

1. **Open file…** loads a file. Its size must match the chip exactly. If it does not, the app says
   so and the write buttons stay disabled.
2. **Write file to chip** asks for confirmation.

![Confirmation before writing](img/03-write-confirm.png)

3. The app checks, saves a **backup of the current contents**, writes, and verifies. The result lists
   every safety check, including those that were **not** performed.

![Safety checks after a write](img/04-safety-checks.png)

**Verify against file** compares the chip with the loaded file at any time.
The backup folder is shown in the settings. Details: [Safety](safety.md).

## 6. The hex view

The **Data** panel shows the current buffer (a chip you read, or a file you opened): offset, 16 bytes
per row in hexadecimal, and the printable characters. It only draws the rows you see, so large
dumps stay smooth. `00` and `ff` bytes are dimmed so real data stands out.

## 7. Settings and language

The gear icon opens the settings:

- **Language**: *System language*, *English* or *Deutsch*. It changes immediately, no restart.
- **Check for new versions**: on by default; see below.
- The backup folder, the version, the license and the **disclaimer**.

![Settings](img/05-settings.png)

![German interface](img/07-german.png)

## 8. Updates

Once a day the app asks GitHub whether a newer version exists. If it does, a dialog shows the
version and its release notes with three choices:

- **Cancel**: close the dialog; you are asked again next time.
- **Download**: opens the release page in your browser. **Nothing is installed automatically.**
- **Skip this version**: never ask about this version again (a later version is offered).

![Update notification](img/06-update.png)

Switch the check off in the settings if you prefer.

## 9. Trying it without hardware

Start the app with the simulator to explore everything without a programmer:

```sh
T48_SIMULATOR=1 npm run dev -w @t48/app          # from a source checkout
```

The header shows a **Simulator** tag. The simulator is a virtual T48 with a blank 24LC64 and keeps
its contents while the app runs.

## 10. When something goes wrong

| Message | What to do |
|---------|------------|
| *The programmer is in use by another program* | Close the vendor tool or `minipro`, then **Check again** |
| *Access to the programmer was denied* | Windows: install a WinUSB driver. Linux: install the [udev rule](../packaging/linux/60-t48-programmer.rules) |
| *Lost contact with the programmer* | Check the cable; the chip was powered down. A half-written chip must be written again; your backup is in the backup folder |
| *The programmer reported over-current* | The chip was powered down. Check the chip, its orientation and the insertion graphic |
| *The file has N bytes, but this chip holds M bytes* | Use a file of exactly the chip size |

Every error message has a **Details** section with the technical text, useful for bug reports
(it contains no serial numbers or personal data).
