/* Test double for minipro's USB layer: no hardware. It logs every message minipro sends and answers like a
 * healthy T48 with an EMPTY socket (version reply from a recorded, sanitized trace; pin levels from a tiny model).
 * Used only to obtain the reference tool's exact request sequence for `minipro -t`. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include "usb.h"

typedef struct { uint8_t pin, byte, mask; } zp;
static const zp VPP[] = {{31,8,1},{30,8,2},{10,8,4},{9,8,8},{4,8,0x10},{3,8,0x20},{2,8,0x40},{1,8,0x80},{32,9,1},{33,9,2},{34,9,4},{36,9,8},{37,9,0x10},{38,9,0x20},{39,9,0x40},{40,9,0x80},{41,12,1}};
static const zp VCC[] = {{1,8,1},{2,8,2},{3,8,4},{4,8,8},{5,8,0x10},{6,8,0x20},{7,8,0x40},{8,8,0x80},{9,9,0x80},{10,9,0x40},{11,9,0x20},{12,9,0x10},{13,9,8},{14,9,4},{15,9,2},{16,9,1},{25,10,1},{26,10,2},{27,10,4},{28,10,8},{29,10,0x10},{30,10,0x20},{31,10,0x40},{32,10,0x80},{33,11,1},{34,11,2},{35,11,4},{36,11,8},{37,11,0x10},{38,11,0x20},{39,11,0x40},{40,11,0x80},{53,16,1},{54,16,2}};
static const zp GND[] = {{1,8,0x80},{2,8,0x40},{3,8,0x20},{4,8,0x10},{5,8,8},{6,8,4},{7,8,2},{8,8,1},{9,9,0x80},{10,9,0x40},{11,9,0x20},{12,9,0x10},{13,9,8},{14,9,4},{15,9,2},{16,9,1},{18,10,0x80},{20,10,0x40},{25,10,0x20},{27,10,0x10},{29,10,8},{30,10,4},{31,10,2},{32,10,1},{33,11,0x80},{34,11,0x40},{35,11,0x20},{36,11,0x10},{37,11,8},{38,11,4},{39,11,2},{40,11,1},{46,16,1},{48,16,2},{56,16,4}};
#define N(a) ((int)(sizeof(a) / sizeof((a)[0])))

static int pull = 0;                 /* 0 none, 1 up, 2 down */
static uint8_t vpp[56], vcc[56], gnd[56], outv[56], outl[56];
static uint8_t last[64];
static size_t last_len;

static const char *VERSION_HEX =
"0001300023010700323032352d30352d333031343a32360000000000000000000000000000000000000000000000000000000000000000001a060000010000";

static void hexline(const char *dir, const uint8_t *b, size_t n) {
	printf("%s %zu ", dir, n);
	for (size_t i = 0; i < n; i++) printf("%02x", b[i]);
	printf("\n");
	fflush(stdout);
}
static void apply(const zp *t, int n, uint8_t *set, const uint8_t *msg) {
	memset(set, 0, 56);
	for (int i = 0; i < n; i++) if (msg[t[i].byte] & t[i].mask) set[t[i].pin - 1] = 1;
}
void *usb_open(uint8_t verbose) { (void)verbose; return calloc(1, 8); }
int usb_close(void *h) { free(h); return 0; }
int minipro_get_devices_count(uint8_t version) { (void)version; return 1; }
int msg_send(void *h, uint8_t *b, size_t n) {
	(void)h;
	hexline("OUT", b, n);
	last_len = n > sizeof(last) ? sizeof(last) : n;
	memcpy(last, b, last_len);
	switch (b[0]) {
	case 0x2d: memset(vpp, 0, 56); memset(vcc, 0, 56); memset(gnd, 0, 56); memset(outv, 0, 56); pull = 0; break;
	case 0x2e: apply(VCC, N(VCC), vcc, b); break;
	case 0x2f: apply(VPP, N(VPP), vpp, b); break;
	case 0x30: apply(GND, N(GND), gnd, b); break;
	case 0x31: pull = 1; memset(outv, 0, 56); break;
	case 0x32: pull = 2; memset(outv, 0, 56); break;
	case 0x36: if (b[4] < 56) { outv[b[4]] = 1; outl[b[4]] = b[1]; } break;
	}
	return 0;
}
int msg_recv(void *h, uint8_t *b, size_t n) {
	(void)h;
	memset(b, 0, n);
	if (last[0] == 0x00) {
		for (size_t i = 0; i < n && VERSION_HEX[2 * i]; i++) { unsigned v; sscanf(VERSION_HEX + 2 * i, "%02x", &v); b[i] = (uint8_t)v; }
	} else if (last[0] == 0x35) {
		b[0] = 0x35;
		int ovc = 0;
		for (int p = 0; p < 56; p++) {
			int level = (pull == 1) ? 1 : 0;
			if (vpp[p] || vcc[p]) level = 1;
			if (gnd[p]) level = 0;
			if (outv[p]) level = outl[p];
			if (gnd[p] && (vpp[p] || vcc[p])) ovc = 1;
			if (level) b[8 + (p >> 3)] |= (uint8_t)(1 << (p & 7));
		}
		b[1] = (uint8_t)ovc;
	}
	hexline("IN ", b, n);
	return 0;
}
int status_recv(void *h, uint8_t *b, size_t n) { return msg_recv(h, b, n); }
int write_payload2(void *h, uint8_t *b, size_t l, size_t limit) { (void)h; (void)b; (void)l; (void)limit; return 0; }
int read_payload2(void *h, uint8_t *b, size_t l, size_t limit) { (void)h; (void)limit; memset(b, 0, l); return 0; }
