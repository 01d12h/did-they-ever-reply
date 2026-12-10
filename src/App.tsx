import { BrowserRouter, Route, Routes } from 'react-router-dom'
import Phone from './pages/Phone'
import Screen from './pages/Screen'
import Room from './pages/Room'
import Track from './pages/Track'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Phone />} />
        <Route path="/play" element={<Phone framed={false} />} />
        <Route path="/screen" element={<Screen />} />
        <Route path="/room" element={<Room />} />
        <Route path="/track" element={<Track />} />
      </Routes>
    </BrowserRouter>
  )
}
