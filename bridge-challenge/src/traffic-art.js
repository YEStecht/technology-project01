// Side elevations face right. Ground contact is y=0 and the point load is at x=0.
// Local origins on the animated groups let the HUD reuse the same art at rest.
const ink = '#20374b'
const glass = '#94dcea'
const light = '#fff0bc'

function wheel(x, r, spoked = false) {
  const inner = spoked ? r - 3 : r * .57
  return `<g transform="translate(${x} ${-r})">
    <circle r="${r}" fill="${ink}" stroke="none"/>
    <circle r="${inner}" fill="${spoked ? '#c2dfe4' : '#a9bdc5'}" stroke="none"/>
    <g class="traffic-wheel" stroke="${ink}" stroke-width="${spoked ? 1.5 : 2}">
      <path d="M0 0v-${inner}m0 ${inner}l${inner * .866} ${inner * .5}m-${inner * .866} -${inner * .5}l-${inner * .866} ${inner * .5}"/>
    </g>
    <circle r="${spoked ? 2 : 1.8}" fill="${light}" stroke="none"/>
  </g>`
}

function walker() {
  return `<g transform="translate(-1 -36)">
    <g class="traffic-limb traffic-limb-back">
      <path d="m0 0-7 17-12 11" fill="none" stroke="#365365" stroke-width="9"/>
      <path d="m-22 28 5 5 7-4" fill="none" stroke="${ink}" stroke-width="6"/>
    </g>
    <g class="traffic-limb traffic-limb-front">
      <path d="m1 0 11 14-1 18" fill="none" stroke="${ink}" stroke-width="9"/>
      <path d="M8 33h13" fill="none" stroke="${ink}" stroke-width="6"/>
    </g>
  </g>
  <path fill="#d98947" d="m-8-59 10-1 7 21-6 7-16-2 1-12-5 6-6-4 9-13z"/>
  <path fill="#4a7d81" d="m-9-57-5 19-8-1 3-16 4-5z"/>
  <path d="m0-53 9 10 10-4" fill="none" stroke="${ink}" stroke-width="8"/>
  <path d="m0-53 9 10 10-4" fill="none" stroke="#edbb88" stroke-width="4"/>
  <path fill="#f0c49b" d="m-4-75 14 1v7l3 3-4 1-2 5-9-2-3-8z"/>
  <path fill="#48767e" d="M-7-71q-2-11 8-12 9-1 11 8l5 2-1 2z"/>`
}

function bicycle() {
  return `${wheel(-27, 15, true)}${wheel(28, 15, true)}
    <path d="m-27-15 13-21 13 21h-26l40-15m-29-10 15 25 16-26 13 26m-15-26h8" fill="none" stroke="${ink}" stroke-width="5"/>
    <path d="m-27-15 13-21 13 21h-26m26 0 16-26" fill="none" stroke="#e7a249" stroke-width="2"/>
    <path d="M-22-40h12" stroke-width="4"/>
    <path d="m-10-49-7 9 15 9-1 13" fill="none" stroke="${ink}" stroke-width="7"/>
    <path fill="#53aaa9" d="m-15-46 8-15 8-2 8 6-11 17z"/>
    <path d="m1-55 7 9 12 1" fill="none" stroke="${ink}" stroke-width="7"/>
    <path d="m1-55 7 9 12 1" fill="none" stroke="#efc298" stroke-width="3.5"/>
    <path fill="#efc298" d="m0-70 14 1-1 9-4 4-8-4z"/>
    <path fill="#f8cd68" d="M-3-67q0-12 11-11 8 0 10 9l-4 3-4-3z"/>`
}

function car() {
  return `<path fill="#e58358" d="m-46-14 2-11 13-5 9-12q2-3 8-3H6q6 0 11 5l12 12 11 3q6 2 6 7v8l-7 2h-76l-9-3z"/>
    <path fill="${glass}" d="m-26-29 9-12h12v12zm26 0v-12h7l15 12z"/>
    <path d="M-1-25v11" stroke="#a75543" stroke-width="2"/>
    <path d="M-41-15h81" stroke="#aa5642" stroke-width="3"/>
    <path fill="${light}" d="m34-23 10 2 1 5-10-2z"/>
    <path fill="#bc4840" d="m-43-24 6-2-1 7-6 1z"/>
    ${wheel(-28, 9)}${wheel(28, 9)}`
}

function bus() {
  return `<path fill="#f1bf58" d="M-47-11v-37q0-6 7-6h76q7 0 9 7l3 20v17l-5 3h-85z"/>
    <path fill="${glass}" d="M-41-46h58v17h-58zM23-46h13q4 0 5 4l2 13H23z"/>
    <path d="M-27-46v17m15-17v17M3-46v17" stroke-width="3"/>
    <path fill="#526d78" d="M21-25h14v17H21z"/>
    <path d="M28-24v14" stroke="#96c5cf" stroke-width="2"/>
    <path d="M-43-21h59" stroke="#c48836" stroke-width="3"/>
    <path d="M40-17h5" stroke="${light}" stroke-width="4"/>
    ${wheel(-30, 8)}${wheel(13, 8)}`
}

function lightTruck() {
  return `<path fill="#628690" d="M-45-16h88v8h-88z"/>
    <path fill="#67aaa6" d="M-46-47h54v29h-54z"/>
    <path d="M-40-41H2m-42 14H2" stroke="#8cc8bb" stroke-width="2.4"/>
    <path fill="#e19353" d="M10-39h18q4 0 7 5l9 16v9H10z"/>
    <path fill="${glass}" d="M16-34h11l9 14H16z"/>
    <path d="M38-15h5" stroke="${light}" stroke-width="3"/>
    ${wheel(-28, 9)}${wheel(27, 9)}`
}

function heavyTruck() {
  return `<path fill="#617989" d="M-46-14h91v6h-91z"/>
    <path fill="#698ca7" d="M-48-45h63v28h-60z"/>
    <path d="m-40-39 4 16m8-16 4 16m8-16 4 16m8-16 4 16" stroke="#adc1cc" stroke-width="3"/>
    <path fill="#ebad56" d="M17-37h17l8 15 5 3v10H15v-9h2z"/>
    <path fill="${glass}" d="M21-33h10l6 12H21z"/>
    <path d="M40-16h5" stroke="${light}" stroke-width="3"/>
    ${wheel(-36, 7)}${wheel(-20, 7)}${wheel(8, 7)}${wheel(34, 7)}`
}

const sprites = {
  walker: walker(),
  bicycle: bicycle(),
  car: car(),
  bus: bus(),
  lightTruck: lightTruck(),
  heavyTruck: heavyTruck(),
}

export function trafficArt(graphic) {
  if (!Object.hasOwn(sprites, graphic)) return ''
  return `<g fill="none" stroke="${ink}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${sprites[graphic]}</g>`
}
