import { afterEach, beforeEach, expect, jest, mock, test } from "bun:test";
import { menuClose, menuHold } from "../src/ui/menu-hold";

const touch = (pageX = 10, pageY = 10, count = 1) => ({ nativeEvent: { pageX, pageY, touches: Array(count) } });

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

test("a resting finger prepares the menu once before the native hold opens it", () => {
  const prepare = mock(() => {});
  const hold = menuHold(prepare);
  hold.onTouchStart(touch());
  jest.advanceTimersByTime(60);
  expect(prepare).not.toHaveBeenCalled();
  hold.onTouchMove(touch(13, 8));
  jest.advanceTimersByTime(100);
  expect(prepare).toHaveBeenCalledTimes(1);
  hold.onTouchEnd();
  jest.advanceTimersByTime(500);
  expect(prepare).toHaveBeenCalledTimes(1);
});

test("a tap, scroll, horizontal pull, second finger or cancellation never builds a menu", () => {
  const prepare = mock(() => {});
  const hold = menuHold(prepare);
  for (const interrupt of [
    hold.onTouchEnd,
    () => hold.onTouchMove(touch(10, 20)),
    () => hold.onTouchMove(touch(30)),
    () => hold.onTouchStart(touch(12, 11, 2)),
    hold.onTouchCancel,
  ]) {
    hold.onTouchStart(touch());
    jest.advanceTimersByTime(25);
    interrupt();
    jest.advanceTimersByTime(500);
  }
  expect(prepare).not.toHaveBeenCalled();
});

test("a menu presents its picker once, after dismissal, even if the animation completion arrives late", () => {
  const show = mock(() => {});
  const menu = menuClose();
  menu.after(show);
  expect(show).not.toHaveBeenCalled();
  menu.closed();
  jest.runAllTimers();
  expect(show).toHaveBeenCalledTimes(1);
  menu.after(show);
  jest.runAllTimers();
  menu.closed();
  expect(show).toHaveBeenCalledTimes(2);
  menu.after(show);
  menu.cancel();
  jest.runAllTimers();
  expect(show).toHaveBeenCalledTimes(2);
});
